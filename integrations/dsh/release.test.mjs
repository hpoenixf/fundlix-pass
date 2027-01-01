import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compare, download, eligible, validate } from './release.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
const bytes = Buffer.from('fixture tarball');
const sha = createHash('sha256').update(bytes).digest('hex');
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const url = 'https://registry.npmjs.org/@fundlix%2fdsh-pass';
const target = '1.10.0';
const row = version => ({
  name: pkg.name, version,
  dist: { integrity, tarball: 'https://registry.npmjs.org/@fundlix/dsh-pass/-/dsh-pass-' + version + '.tgz' }
});
function registry(latest = target, overrides = {}) {
  const versions = { '0.0.0-stage': {}, '0.1.0-alpha.6': {}, [latest]: row(latest), ...overrides };
  return async (input, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, undefined);
    if (input === url) return Response.json({ name: pkg.name, 'dist-tags': { latest }, versions });
    if (input === url + '/' + target) return versions[target] ? Response.json(versions[target]) :
      Response.json('version not found: ' + target, { status: 404 });
    assert.equal(input, row(target).dist.tarball);
    return new Response(bytes);
  };
}

test('canonical stable tags, safe numeric ordering and fixed DSH package identity', () => {
  for (const version of ['1.0.1', '1.10.0', '2.0.0', '10.24.102']) validate({ ...pkg, version }, 'dsh-v' + version);
  for (const version of ['01.1.1', '1.01.1', '1.1.00', '1.0', '1.0.0-rc.1', '1.0.1+ci', '9007199254740992.0.0', 'v1.0.0', '1.0.0\n']) {
    assert.throws(() => validate({ ...pkg, version }, 'dsh-v' + version));
  }
  assert.ok(compare('1.10.0', '1.9.99') > 0 && compare('2.0.0', '1.99.99') > 0);
  assert.throws(() => validate(pkg, 'v' + pkg.version));
  assert.throws(() => validate(pkg, 'dsh-v0.0.0'));
  for (const change of [{ name: '@fundlix/pass' }, { dependencies: {} }, { repository: {} },
    { publishConfig: { ...pkg.publishConfig, tag: 'next' } }, { scripts: { test: '', prepare: '' } }]) {
    assert.throws(() => validate({ ...pkg, ...change }, 'dsh-v' + pkg.version));
  }
});

test('only a later unpublished release is eligible, an identical latest skips the upload', async () => {
  assert.equal(await eligible(target, bytes, registry('1.9.7')), true);
  assert.equal(await eligible(target, bytes, registry()), false);
  await assert.rejects(eligible(target, Buffer.from('different'), registry()), /different bytes/);
  await assert.rejects(eligible(target, bytes, registry('2.0.0')), /behind latest/);
  await assert.rejects(eligible(target, bytes, registry('1.8.0', { '1.11.0': row('1.11.0') })), /newer stable/);
  await assert.rejects(eligible(target, bytes, registry('1.8.0', { '1.9.0': row('1.9.0') })), /Inconsistent/);
  await assert.rejects(eligible(target, bytes, registry('1.9.0', { [target]: row(target) })), /exists without/);
  await assert.rejects(eligible(target, bytes, registry('0.0.0-stage')), /canonical/);
});

test('registry faults, stale indexes, wrong identity and unexpected 404 are never publish permission', async () => {
  for (const response of [Response.json('missing', { status: 404 }), new Response('', { status: 403 }),
    Response.json({ ...row(target), name: '@fundlix/pass' }), Response.json({ ...row(target), version: '0.0.0' }),
    Response.json({ ...row(target), dist: { integrity, tarball: 'https://example.org/file' } }),
    Response.json({ ...row(target), dist: { ...row(target).dist, integrity: 'sha512-' + 'X'.repeat(86) + '==' } }),
    Response.json('version not found: ' + target, { status: 404 })]) {
    await assert.rejects(eligible(target, bytes, (u, o) => u === url ? registry()(u, o) : response));
  }
  await assert.rejects(eligible(target, bytes, (u, o) => u === url ? registry('1.9.0')(u, o) : registry()(u, o)));
  await assert.rejects(eligible(target, bytes, () => new Response('', { status: 404 })));
});

test('consumer tolerates lagging latest, exact endpoint, transient failure and CDN in sequence', async () => {
  const sleeps = [];
  const request = async (u, opts) => {
    if (sleeps.length === 0) return registry('1.9.2')(u, opts);
    if (sleeps.length === 1 && u !== url) return registry('1.9.2')(u, opts);
    if (sleeps.length === 2) return new Response('', { status: 503 });
    if (sleeps.length === 3) return registry(target, { [target]: undefined })(u, opts);
    if (sleeps.length === 4 && u.endsWith('.tgz')) return new Response('', { status: 404 });
    return registry()(u, opts);
  };
  assert.deepEqual(await download(target, sha, request, ms => sleeps.push(ms)), bytes);
  assert.deepEqual(sleeps, [5000, 10000, 20000, 30000, 60000]);
});
test('npm install index can lag independently of npm view, but conflicting bytes stop immediately', async () => {
  const sleeps = [];
  const install = fn => (u, opts) => u === url && opts.headers.accept.startsWith('application/vnd.npm.install-v1+json')
    ? fn()(u, opts) : registry()(u, opts);
  assert.deepEqual(await download(target, sha, install(() => registry(sleeps.length ? target : '1.9.2')),
    ms => sleeps.push(ms)), bytes);
  assert.deepEqual(sleeps, [5000]);
  const fail = () => assert.fail('must not retry');
  const bad = { ...row(target), dist: { ...row(target).dist, integrity: 'sha512-' + 'X'.repeat(86) + '==' } };
  await assert.rejects(download(target, sha, install(() => registry(target, { [target]: bad })), fail), /Install integrity/);
  await assert.rejects(download(target, sha, install(() => registry('2.0.0')), fail), /newer release/);
});

test('consumer stops on wrong bytes, integrity or permission and bounds propagation waits', async () => {
  const fail = () => assert.fail('must not retry');
  await assert.rejects(download(target, '0'.repeat(64), registry(), fail), /SHA-256/);
  const bad = { ...row(target), dist: { ...row(target).dist, integrity: 'sha512-' + 'X'.repeat(86) + '==' } };
  await assert.rejects(download(target, sha, registry(target, { [target]: bad }), fail), /SHA-512/);
  await assert.rejects(download(target, sha, () => new Response('', { status: 403 }), fail), /stable channel/);
  let waits = 0;
  await assert.rejects(download(target, sha, registry('1.9.0'), () => waits++), /retry consumer only/);
  assert.equal(waits, 11);
});

test('paired plugins pin both versions, identity, destination and registry bytes', async () => {
  const { validate } = await import('../plugins-publish.mjs');
  const { registryChecks } = await import('./release.mjs');
  const name = '@fundlix/pass-plugins';
  const manifest = { name, version: target, publishConfig: pkg.publishConfig,
    repository: { type: 'git', url: pkg.repository.url }, bin: { 'fundlix-pass-memory': './src/private/cli.mjs' } };
  validate(manifest, target, 'dsh-v' + target);
  for (const change of [{ version: '1.0.0' }, { name: pkg.name }, { private: true }, { scripts: {} },
    { publishConfig: {} }, { repository: {} }]) {
    assert.throws(() => validate({ ...manifest, ...change }, target, 'dsh-v' + target));
  }
  assert.throws(() => validate(manifest, target, 'v' + target));
  assert.throws(() => registryChecks('@fundlix/pass'));
  const paired = registryChecks(name);
  const request = async (input, options) => {
    assert.match(input, /pass-plugins/);
    const response = await registry()(input.replaceAll('pass-plugins','dsh-pass'), options);
    return input.endsWith('.tgz') ? response : new Response((await response.text()).replaceAll('dsh-pass','pass-plugins'));
  };
  assert.equal(await paired.eligible(target, bytes, request), false);
  await assert.rejects(paired.eligible(target, Buffer.from('wrong'), request));
  assert.deepEqual(await paired.download(target, sha, request), bytes);
});
