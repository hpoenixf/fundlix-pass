import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chmodSync, copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync, openSync, closeSync, constants, renameSync, existsSync } from 'node:fs';
import { checkedLocalFD, macLocal } from './platform.mjs';
import { backupNew, commit, decode, encode, privateDir, readBytes, token, transaction } from './vault.mjs';

const password = Buffer.from('only-test-fixtures');
const id = token();
const oldBytes = encode(new Map([[id, 'first fixture']]), password);
const newBytes = encode(new Map([[id, 'second fixture']]), password);

function tempHome(t) {
  const home = mkdtempSync(join(tmpdir(), 'pass-durability-'));
  const old = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { process.env.HOME = old; rmSync(home, { recursive: true, force: true }); });
  return home;
}

// Crash the actual writer at a named filesystem boundary in a disposable child.
// The hooks exist only in this test process, never in the package.
function interrupt(method, after, operation) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const original = fs[${JSON.stringify(method)}];
    fs[${JSON.stringify(method)}] = (...args) => {
      if (${after}) original(...args);
      process.kill(process.pid, 'SIGKILL');
    };
    syncBuiltinESMExports();
    const { commit, backupNew, transaction } = await import('./vault.mjs');
    const data = fs.readFileSync(0);
    transaction(() => ${operation});
  `], { input: newBytes, cwd: import.meta.dirname, timeout: 10000 });
  assert.equal(child.signal, 'SIGKILL', child.stderr?.toString());
}

for (const [method, after, replaced] of [
  ['writeFileSync', false, false], ['fsyncSync', false, false],
  ['renameSync', false, false], ['renameSync', true, true]
]) {
  test('killed writer: ' + method + (after ? ' after' : ' before'), t => {
    tempHome(t);
    transaction(() => commit(oldBytes, true));
    interrupt(method, after, 'commit(data, false)');
    const bytes = transaction(() => readBytes());
    assert.ok(bytes.equals(replaced ? newBytes : oldBytes));
    assert.equal(decode(bytes, password).records.get(id), replaced ? 'second fixture' : 'first fixture');
    for (const file of readdirSync(privateDir())) {
      assert.ok(!readFileSync(join(privateDir(), file)).includes('fixture'));
    }
    transaction(() => commit(newBytes, false));
    assert.ok(readBytes().equals(newBytes));
  });
}

test('backup publication interruption, independent recovery and no overwrite', t => {
  const home = tempHome(t);
  const file = join(home, 'copy');
  interrupt('linkSync', false, "backupNew(process.env.HOME + '/copy', data)");
  assert.throws(() => readBytes(file), { code: 'ENOENT' });
  interrupt('linkSync', true, "backupNew(process.env.HOME + '/copy', data)");
  assert.ok(readFileSync(file).equals(newBytes));
  // SIGKILL before unlink leaves a second link. Recover to an independent inode.
  const recovered = join(home, 'recovered');
  copyFileSync(file, recovered);
  chmodSync(recovered, 0o600);
  assert.equal(decode(readBytes(recovered), password).records.get(id), 'second fixture');
  assert.throws(() => backupNew(file, oldBytes));
  assert.ok(readFileSync(file).equals(newBytes));
});

test('maximum count and UTF-8 byte boundary round-trip, rejection leaves old vault intact', t => {
  tempHome(t);
  const full = new Map(Array.from({ length: 128 }, () => [token(), '🪁'.repeat(2048)]));
  transaction(() => commit(encode(full, password), true));
  const before = readBytes();
  assert.deepEqual(decode(before, password).records, full);
  assert.throws(() => encode(new Map([...full, [token(), 'extra']]), password));
  assert.throws(() => encode(new Map([[id, '🪁'.repeat(2048) + 'a']]), password));
  assert.ok(readBytes().equals(before));
});

test('truncated backup and failed retry never overwrite a previous snapshot', t => {
  const home = tempHome(t);
  const backup = join(home, 'copy');
  backupNew(backup, oldBytes);
  for (const size of [0, 1, 64, oldBytes.length - 1]) {
    const partial = join(home, 'truncated');
    writeFileSync(partial, oldBytes.subarray(0, size), { mode: 0o600 });
    assert.throws(() => decode(readBytes(partial), password));
    assert.throws(() => backupNew(backup, newBytes));
    assert.ok(readBytes(backup).equals(oldBytes));
  }
});

// A distinct process cannot enter a live local writer's critical section.
// The same lock is reacquired after release; the killed-writer tests above
// separately prove release following SIGKILL at each interruption boundary.
test('independent process lock contention and release', t => {
  tempHome(t);
  const child = () => spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { transaction } from './vault.mjs';
    try { transaction(() => console.log('ENTERED')); }
    catch { process.exitCode = 42; }
  `], { cwd: import.meta.dirname, encoding: 'utf8', timeout: 10000 });
  transaction(() => {
    const r = child();
    assert.equal(r.status, 42);
    assert.doesNotMatch(r.stdout, /ENTERED/);
  });
  const r = child();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /ENTERED/);
});

// Only newly created synthetic fixtures receive a test ACL. Never use a real
// vault or change permissions on any existing user or system directory.
function fixtureACL(path) {
  // ACL presence, not a denial of the current test process's cleanup access.
  const set = spawnSync('/bin/chmod', ['+a', 'everyone allow read', path], { stdio: 'ignore' });
  assert.equal(set.status, 0);
}
function clearFixtureACL(path) {
  if (existsSync(path)) assert.equal(spawnSync('/bin/chmod', ['-N', path], { stdio: 'ignore' }).status, 0);
}

test('macOS FD qualification rejects ACL-bound object even when its path changes', { skip: !macLocal }, t => {
  const home = tempHome(t);
  const source = join(home, 'fixture'), moved = join(home, 'moved');
  writeFileSync(source, oldBytes, { mode: 0o600 });
  let aclPath = source;
  fixtureACL(source);
  try {
    const original = openSync(source, constants.O_RDONLY);
    try {
      assert.equal(checkedLocalFD(original), false);
      renameSync(source, moved);
      aclPath = moved;
      writeFileSync(source, newBytes, { mode: 0o600 });
      const replacement = openSync(source, constants.O_RDONLY);
      try { assert.equal(checkedLocalFD(replacement), true); assert.equal(checkedLocalFD(original), false); }
      finally { closeSync(replacement); }
    } finally { closeSync(original); }
  } finally { clearFixtureACL(aclPath); }
});

test('macOS rejects ACL parent before backup source read or target creation', { skip: !macLocal }, t => {
  const home = tempHome(t);
  const dir = join(home, 'acl-parent'); mkdirSync(dir, { mode: 0o700 });
  const source = join(dir, 'source'); writeFileSync(source, oldBytes, { mode: 0o600 });
  fixtureACL(dir);
  try {
    assert.throws(() => readBytes(source));
    assert.throws(() => backupNew(join(dir, 'new-backup'), newBytes));
    assert.deepEqual(readdirSync(dir), ['source']);
    assert.ok(readFileSync(source).equals(oldBytes));
  } finally { clearFixtureACL(dir); }
});

test('macOS rejects unqualified home, and non-APFS directory FD', { skip: !macLocal }, t => {
  const home = tempHome(t);
  fixtureACL(home);
  try {
    assert.throws(() => transaction(() => commit(oldBytes, true)));
    assert.deepEqual(readdirSync(home), []);
  } finally { clearFixtureACL(home); }
  // Read-only metadata of a standard devfs directory; never create files there.
  const dev = openSync('/dev', constants.O_RDONLY | constants.O_DIRECTORY);
  try { assert.equal(checkedLocalFD(dev), false); } finally { closeSync(dev); }
});
