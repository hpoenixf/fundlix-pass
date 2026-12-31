import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, chmodSync, statSync, symlinkSync, renameSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encode, decode, commit, transaction, token, readBytes, grantFor, selected, privateDir } from './vault.mjs';
import { approve, registerPrivate, lock, revoke, request } from './private-session.mjs';

const pass = Buffer.from('fixture-password-only');
const id = token(), other = token();
const data = new Map([[id, 'fixture only: paper kites'], [other, 'fixture only: clouds']]);
const bytes = encode(data, pass);
const { keys } = decode(bytes, pass);
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'pass-test-'));
  const previous = process.env.HOME;
  process.env.HOME = root;
  t.after(() => {
    process.env.HOME = previous;
    rmSync(root, { recursive: true, force: true });
  });
  transaction(() => commit(bytes, true));
}

test('no plaintext on disk, wrong passwords, changed ciphertext or missing records refused', t => {
  setup(t);
  assert.deepEqual(decode(readBytes(), pass).records, data);
  assert.ok(!bytes.includes('paper kites') && !bytes.includes(keys[id]));
  assert.throws(() => decode(bytes, Buffer.from('wrong-password-only')));
  const envelope = JSON.parse(bytes);
  delete envelope.items[other];
  assert.throws(() => decode(Buffer.from(JSON.stringify(envelope)), pass));
  const modified = Buffer.from(bytes);
  modified[modified.length - 9] ^= 1;
  assert.throws(() => decode(modified, pass));
  assert.throws(() => transaction(() => commit(bytes, true)));
  assert.throws(() => transaction(() => transaction(() => {})));
});

test('one grant cannot open the second record or follow a vault rewrite', t => {
  setup(t);
  const grant = grantFor(bytes, keys, id);
  assert.equal(selected(grant), data.get(id));
  assert.throws(() => selected({ ...grant, id: other }));
  assert.throws(() => grantFor(bytes, keys, '__proto__'));
  const changed = encode(data, pass);
  transaction(() => commit(changed, false));
  assert.throws(() => selected(grant));
  assert.notEqual(decode(changed, pass).keys[id], keys[id]);
});

test('unsafe permissions and symlink fail closed', t => {
  setup(t);
  const file = join(privateDir(), 'vault');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  chmodSync(file, 0o644);
  assert.throws(() => readBytes());
  chmodSync(file, 0o600);
  renameSync(file, file + '.moved');
  symlinkSync(file + '.moved', file);
  assert.throws(() => readBytes());
});

test('session ring: approval, isolation, replay, revocation and global lock',
  { skip: process.env.PASS_ISOLATED_KEYRING !== '1' }, t => {
    setup(t);
    let cmd, provider;
    registerPrivate({
      commands: { register: row => { cmd = row; } },
      systemPrompt: { context: row => { provider = row; } }
    });
    const session = {};
    const run = (rawInput, target = session) => cmd.handler({ agent: { session: target }, rawInput });
    const brief = (target = session) => provider.text({ session: target });
    for (const operation of ['clear', 'revoke', 'lock']) {
      const code = run('request').text.match(/[a-f0-9]{32}/)[0];
      assert.equal(run('select').kind, 'error');
      assert.equal(brief(), '');
      const grant = grantFor(bytes, keys, id);
      approve(code, grant);
      assert.throws(() => approve(code, grant));
      assert.equal(brief(), '');
      assert.equal(run('select', {}).kind, 'error');
      assert.equal(run('select').kind, 'success');
      assert.equal(brief({}), '');
      assert.match(brief(), /paper kites/);
      assert.doesNotMatch(brief(), /clouds/);
      if (operation === 'clear') assert.match(run('clear').text, /已撤销/);
      if (operation === 'revoke') assert.equal(revoke(code), true);
      if (operation === 'lock') lock();
      assert.equal(brief(), '');
      assert.equal(run('select').kind, 'error');
    }
  });

test('a shortened kernel timeout really stops an already selected context',
  { skip: process.env.PASS_ISOLATED_KEYRING !== '1' }, async t => {
    setup(t);
    const { execFileSync } = await import('node:child_process');
    const ctl = (...args) => execFileSync('keyctl', args, { encoding: 'utf8' }).trim();
    let cmd, provider;
    registerPrivate({
      commands: { register: row => { cmd = row; } },
      systemPrompt: { context: row => { provider = row; } }
    });
    const session = {};
    const run = rawInput => cmd.handler({ agent: { session }, rawInput });
    const code = run('request').text.match(/[a-f0-9]{32}/)[0];
    approve(code, grantFor(bytes, keys, id));
    assert.equal(run('select').kind, 'success');
    const key = ctl('search', '@s', 'user', 'pass-grant-' + code);
    ctl('timeout', key, '1');
    await new Promise(resolve => setTimeout(resolve, 2100));
    assert.equal(provider.text({ session }), '');
    assert.equal(run('select').kind, 'error');
  });

test('lock never creates a new ring, and clears only this plugin in the current kernel session',
  { skip: process.env.PASS_ISOLATED_KEYRING !== '1' }, async t => {
    setup(t);
    const { execFileSync } = await import('node:child_process');
    const { request } = await import('./private-session.mjs');
    const outer = request();
    // A second, initially empty session must not see or clear the first one.
    const script = `
      import assert from 'node:assert/strict';
      import { execFileSync, spawnSync } from 'node:child_process';
      import { keyctl, lock, request, revoke } from './private-session.mjs';
      const lookup = () => spawnSync(keyctl, ['search', '@s', 'keyring', 'fundlix-dsh-private-v1-' + process.getuid()]);
      assert.equal(lookup().status, 1);
      assert.equal(revoke(process.argv[1]), false);
      lock();
      assert.equal(lookup().status, 1);
      const unrelated = execFileSync(keyctl, ['padd', 'user', 'unrelated-test', '@s'], { input: 'fixture' }).toString().trim();
      const a = request(), b = request();
      assert.equal(lookup().status, 0);
      assert.ok(revoke(a));
      assert.equal(revoke(a), false);
      assert.ok(revoke(b));
      const pending = request();
      lock();
      assert.equal(revoke(pending), false);
      assert.equal(execFileSync(keyctl, ['pipe', unrelated]).toString(), 'fixture');
    `;
    execFileSync('/usr/bin/keyctl', ['session', '-', process.execPath, '--input-type=module', '-e', script, outer],
      { cwd: import.meta.dirname, env: { ...process.env, PATH: '/nonexistent' }, timeout: 25000 });
    assert.equal(revoke(outer), true);
  });

test('non-Linux DSH private context and session commands fail closed', { skip: process.platform === 'linux' }, () => {
  let cmd, provider;
  registerPrivate({ commands: { register: row => { cmd = row; } },
    systemPrompt: { context: row => { provider = row; } } });
  const session = {};
  for (const action of ['help', 'request', 'status', 'select', 'clear']) {
    const result = cmd.handler({ agent: { session }, rawInput: action });
    assert.equal(result.kind, 'error');
    assert.match(result.text, /仅支持 Linux/);
    assert.equal(provider.text({ session }), '');
  }
});

test('direct non-Linux private-session APIs reject without creating vault or grant lock',
  { skip: process.platform === 'linux' }, t => {
    const root = mkdtempSync(join(tmpdir(), 'pass-session-refusal-'));
    const previous = process.env.HOME; process.env.HOME = root;
    t.after(() => { process.env.HOME = previous; rmSync(root, { recursive: true, force: true }); });
    for (const call of [request, () => approve('a'.repeat(32), {}), () => revoke('a'.repeat(32)), lock]) {
      assert.throws(call, /仅支持 Linux/);
      assert.deepEqual(readdirSync(root), []);
    }
  });
