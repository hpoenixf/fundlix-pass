// DSH CLI. Also exposes read-only registry checks for the paired package. Registry access is anonymous and read-only, even in the OIDC job.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const name = '@fundlix/dsh-pass';
const registry = 'https://registry.npmjs.org/';
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sri = bytes => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

function parts(version) {
  assert.equal(typeof version, 'string');
  assert.ok(stable.test(version), 'Expected a canonical stable MAJOR.MINOR.PATCH');
  const numbers = version.split('.').map(Number);
  assert.ok(numbers.every(Number.isSafeInteger), 'Version exceeds npm limits');
  return numbers;
}

export function compare(a, b) {
  const x = parts(a), y = parts(b);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export function validate(pkg, tag) {
  parts(pkg.version);
  assert.equal(tag, 'dsh-v' + pkg.version);
  assert.equal(pkg.name, name);
  assert.deepEqual(pkg.repository, {
    type: 'git', url: 'git+https://github.com/hpoenixf/fundlix-pass.git', directory: 'integrations/dsh'
  });
  assert.deepEqual(pkg.publishConfig, { access: 'public', tag: 'latest', registry });
  assert.deepEqual(pkg.dependencies, { '@fundlix/pass': '0.1.0-alpha.1' });
  assert.equal(pkg.optionalDependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
  assert.deepEqual(Object.keys(pkg.scripts), ['test']);
  assert.ok(!pkg.private);
}

export function registryChecks(name) {
  assert.ok(['@fundlix/dsh-pass', '@fundlix/pass-plugins'].includes(name));
  const metadata = registry + name.replace('/', '%2f');
  const tarball = version => registry + name + '/-/' + name.split('/')[1] + '-' + version + '.tgz';
  function record(row, version) {
    assert.equal(row?.name, name);
    assert.equal(row.version, version);
    assert.equal(row.dist?.tarball, tarball(version));
    assert.match(row.dist.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
    return row.dist.integrity;
  }

  class Pending extends Error {}
  async function read(url, request, accept = '*/*') {
    // No npm config, credentials or redirects. A missing package is never a bootstrap signal.
    const response = await request(url, {
      redirect: 'error', headers: { 'cache-control': 'no-cache', accept }, signal: AbortSignal.timeout(15000)
    });
    if (response.status === 429 || response.status >= 500) throw new Pending('HTTP ' + response.status);
    return response;
  }

  // Check both registry views. Only an explicit npm version miss and a strictly
  // newer candidate can authorize one upload. Partial propagation is read-only.
  async function inspect(version, request = fetch) {
    parts(version);
    const response = await read(metadata, request);
    assert.equal(response.status, 200, 'Cannot establish the existing stable channel');
    const pkg = await response.json();
    assert.equal(pkg.name, name);
    const latest = pkg['dist-tags']?.latest;
    const order = compare(version, latest);
    assert.ok(order >= 0, 'Refusing a version behind latest');
    if (!pkg.versions?.[latest]) throw new Pending('Latest record not visible yet');
    const current = record(pkg.versions[latest], latest);
    for (const known of Object.keys(pkg.versions).filter(v => stable.test(v))) {
      assert.ok(compare(version, known) >= 0, 'A newer stable version already exists');
      if (known !== version) assert.ok(compare(latest, known) >= 0, 'Inconsistent stable channel');
    }
    const exact = await read(metadata + '/' + version, request);
    const indexed = pkg.versions[version];
    if (exact.status === 404) {
      assert.equal(await exact.json(), 'version not found: ' + version, 'Unrecognized registry 404');
      if (indexed) throw new Pending('Exact version not visible yet');
      assert.ok(order > 0);
      return { latest, eligible: true };
    }
    assert.equal(exact.status, 200, 'Cannot establish exact version');
    const integrity = record(await exact.json(), version);
    if (!indexed || order > 0) throw new Pending('Version exists without matching latest');
    assert.equal(integrity, current, 'Conflicting registry integrity');
    return { latest, eligible: false, integrity };
  }

  async function eligible(version, bytes, request = fetch) {
    const state = await inspect(version, request);
    if (!state.eligible) assert.equal(state.integrity, sri(bytes), 'Existing version has different bytes');
    return state.eligible;
  }

  async function download(version, expected, request = fetch, sleep = wait) {
    assert.match(expected, /^[a-f0-9]{64}$/);
    for (const seconds of [0, 5, 10, 20, 30, 60, 60, 60, 60, 60, 60, 60]) {
      if (seconds) await sleep(seconds * 1000);
      try {
        const state = await inspect(version, request);
        if (state.eligible) throw new Pending('Waiting for public latest');
        // npm install/pack uses a separately cached, abbreviated document. On
        // 1.0.1 it lagged behind both npm view and the public tarball.
        const install = await read(metadata, request,
          'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8, */*');
        assert.equal(install.status, 200, 'Cannot check npm install metadata');
        const index = await install.json();
        assert.equal(index.name, name);
        const order = compare(version, index['dist-tags']?.latest);
        assert.ok(order >= 0, 'Install metadata points at a newer release');
        if (order || !index.versions?.[version]) throw new Pending('Waiting for npm install metadata');
        assert.equal(record(index.versions[version], version), state.integrity, 'Install integrity mismatch');
        const response = await read(tarball(version), request);
        if (response.status === 404) throw new Pending('Waiting for the npm CDN');
        assert.equal(response.status, 200, 'Public tarball unavailable');
        const chunks = [];
        let length = 0;
        for await (const chunk of response.body) {
          length += chunk.length;
          assert.ok(length <= 2 * 1024 * 1024, 'Unexpected plugin archive size');
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        assert.equal(sha256(bytes), expected, 'Public SHA-256 mismatch');
        assert.equal(sri(bytes), state.integrity, 'Public SHA-512 mismatch');
        return bytes;
      } catch (err) {
        if (!(err instanceof Pending) && err.name !== 'TimeoutError' &&
            !(err instanceof TypeError && err.message === 'fetch failed')) throw err;
        console.log(version, err.message);
      }
    }
    throw Error('Readback incomplete. Inspect npm and retry consumer only. Do not replay publish.');
  }

  return { inspect, eligible, download };
}
export const { inspect, eligible, download } = registryChecks(name);

if (import.meta.main) {
  const [action, file] = process.argv.slice(2);
  const env = process.env;
  const output = (key, value) => appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
  const version = pkg.version;
  if (action === 'preview') {
    // For unchanged packages, PR verification can exercise actual public bytes.
    // Work in progress with a different digest still tests the local tarball.
    const bytes = readFileSync(file);
    const state = await inspect(version);
    if (state.integrity === sri(bytes)) {
      const publicBytes = await download(version, sha256(bytes));
      writeFileSync(file, publicBytes);
      console.log('Testing identical public npm package', name, version, sha256(publicBytes));
    } else console.log('Testing local candidate', name, version);
  } else {
    assert.equal(env.GITHUB_REPOSITORY, 'hpoenixf/fundlix-pass');
    assert.equal(env.GITHUB_EVENT_NAME, 'push');
    assert.equal(env.GITHUB_REF_PROTECTED, 'true');
    assert.equal(env.GITHUB_REF, 'refs/tags/dsh-v' + version);
    validate(pkg, env.GITHUB_REF_NAME);
    if (action === 'consumer') {
      const bytes = await download(version, env.EXPECTED_SHA);
      writeFileSync(file, bytes, { flag: 'wx' });
      console.log('Verified anonymous latest', name, version, sha256(bytes), sri(bytes));
    } else {
      assert.ok(['qualify', 'recheck'].includes(action));
      const bytes = readFileSync(file);
      const sha = sha256(bytes);
      if (action === 'recheck') assert.equal(sha, env.EXPECTED_SHA);
      const manifest = JSON.parse(execFileSync('tar', ['-xOzf', file, 'package/package.json']));
      assert.deepEqual(manifest, pkg);
      const publish = await eligible(version, bytes);
      output('sha', sha);
      output('eligible', publish);
      console.log(name, version, sha, publish ? 'eligible' : 'already published, skip upload');
    }
  }
}
