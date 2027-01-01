import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, existsSync, linkSync, symlinkSync, unlinkSync, chmodSync, copyFileSync, mkdtempSync, realpathSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { grantTransaction, readTransaction, backupNew, commit, decode, encode, privateDir, readBytes, token, transaction } from './vault.mjs';

const password = Buffer.from('only-test-fixtures');
const id = token();
const oldBytes = encode(new Map([[id, 'first fixture']]), password);
const newBytes = encode(new Map([[id, 'second fixture']]), password);

function stagingDir() {
  return process.platform === 'darwin' ? privateDir() : join(privateDir(), '.pass-staging');
}

function tempHome(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'pass-durability-')));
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
      if (${method === 'fsyncSync'} && fs.fstatSync(args[0]).isDirectory()) return original(...args);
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
    const pending = () => readdirSync(stagingDir()).filter(f => f.startsWith('.pass-write-'));
    assert.equal(pending().length, replaced ? 0 : 1);
    const bytes = transaction(() => readBytes());
    assert.deepEqual(pending(), []);
    assert.ok(bytes.equals(replaced ? newBytes : oldBytes));
    assert.equal(decode(bytes, password).records.get(id), replaced ? 'second fixture' : 'first fixture');
    for (const file of readdirSync(privateDir())) {
      if (file === '.pass-staging') { assert.deepEqual(readdirSync(stagingDir()), []); continue; }
      assert.ok(!file.startsWith('.pass-write-'));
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

test('a backup with a token-shaped filename survives the next write', t => {
  tempHome(t);
  const file = join(privateDir(), token() + '.tmp');
  backupNew(file, oldBytes);
  transaction(() => commit(newBytes, true));
  assert.deepEqual(readBytes(file), oldBytes);
  assert.throws(() => backupNew(join(privateDir(), '.pass-write-' + token() + '.tmp'), oldBytes));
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

test('only a vault writer reclaims verified staging files without reading their contents', t => {
  tempHome(t);
  const dir = stagingDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const orphan = join(dir, '.pass-write-' + token() + '.tmp');
  const other = join(privateDir(), 'backup');
  const legacy = join(privateDir(), '.pass-write-' + token() + '.tmp');
  if (process.platform === 'linux') writeFileSync(legacy, oldBytes, { mode: 0o600 });
  writeFileSync(other, oldBytes, { mode: 0o600 });
  writeFileSync(orphan, Buffer.alloc(2 * 1024 * 1024), { mode: 0o600 });
  readTransaction(() => assert.ok(existsSync(orphan)));
  grantTransaction(() => assert.ok(existsSync(orphan)));
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { transaction } from './vault.mjs';
    fs.readFileSync = () => { throw Error('unexpected staging read'); };
    syncBuiltinESMExports();
    transaction(() => {});
  `], { cwd: import.meta.dirname });
  assert.equal(child.status, 0, child.stderr.toString());
  assert.ok(!existsSync(orphan));
  for (const create of [linkSync, symlinkSync]) {
    create(other, orphan);
    assert.throws(() => transaction(() => {}));
    assert.ok(existsSync(orphan));
    unlinkSync(orphan);
  }
  writeFileSync(orphan, newBytes, { mode: 0o600 });
  chmodSync(orphan, 0o644);
  assert.throws(() => transaction(() => {}));
  assert.deepEqual(readFileSync(orphan), newBytes);
  assert.deepEqual(readBytes(other), oldBytes);
  if (process.platform === 'linux') assert.deepEqual(readBytes(legacy), oldBytes);
});
