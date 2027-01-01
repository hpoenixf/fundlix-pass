// Real independent processes. Keep all state inside an owned disposable HOME.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, readFileSync, existsSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { transaction, readTransaction, grantTransaction, commit, readBytes } from '../src/private/vault.mjs';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'pass-locks-')));
process.env.HOME = home;
process.env.FUNDLIX_PASS_LANG = 'en';
const dir = join(home, '.fundlix-private');
const sentinel = join(home, 'partial');
const run = (lock, fn) => [ '--input-type=module', '-e',
  "import { " + lock + " } from './src/private/vault.mjs'; import fs from 'node:fs'; " + lock + '(() => {' + fn + '});' ];
async function hold(lock) {
  const child = spawn(process.execPath, run(lock, "console.log('ready');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15000)"));
  const ready = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')]);
  assert.equal(ready[0]?.toString().trim(), 'ready');
  return async () => {
    const exit = once(child, 'exit');
    child.kill('SIGKILL');
    assert.equal((await exit)[1], 'SIGKILL');
  };
}
try {
  const bytes = Buffer.from('fixture');
  transaction(() => commit(bytes, true));
  for (const mode of ['readTransaction','transaction','grantTransaction']) {
    const release = await hold(mode);
    try {
      if (mode === 'readTransaction') assert.deepEqual(readTransaction(() => readBytes()), bytes);
      if (mode === 'transaction') assert.throws(() => readTransaction(() => {}), /busy/);
      if (mode !== 'grantTransaction') assert.throws(() => transaction(() => commit(Buffer.from('changed'), false)), /busy/);
      else {
        const start = performance.now();
        assert.throws(() => grantTransaction(() => writeFileSync(sentinel, 'bad')), /busy/);
        const elapsed = performance.now() - start;
        assert.ok(elapsed >= 1900 && elapsed < 5000, String(elapsed));
        assert.ok(!existsSync(sentinel));
      }
    } finally { await release(); }
    grantTransaction(() => {});
    assert.deepEqual(transaction(() => readBytes()), bytes);
  }
  const release = await hold('grantTransaction');
  const waiter = spawn(process.execPath, run('grantTransaction', "fs.writeFileSync(process.env.HOME + '/partial', 'once')"));
  const exit = once(waiter, 'exit');
  await delay(600);
  assert.ok(!existsSync(sentinel));
  await release();
  assert.equal((await exit)[0], 0);
  assert.equal(readFileSync(sentinel, 'utf8'), 'once');
  if (process.platform === 'darwin') {
    for (const path of [home, dir, join(dir, 'vault'), join(dir, 'lock')]) {
      execFileSync('/bin/chmod', ['+a', 'everyone allow read', path]);
      try { assert.throws(() => readTransaction(() => readBytes())); }
      finally { execFileSync('/bin/chmod', ['-N', path]); }
    }
    chmodSync(dir, 0o750);
    assert.throws(() => readBytes());
    chmodSync(dir, 0o700);
    assert.deepEqual(readBytes(), bytes);
    const empty = mkdtempSync(join(home, 'empty-'));
    const missing = spawnSync(process.execPath, ['--input-type=module','-e', `
      import cp from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      cp.spawnSync = () => ({status: null});
      syncBuiltinESMExports();
      (await import('./src/private/vault.mjs')).privateDir();
    `], { env: { ...process.env, HOME: empty } });
    assert.equal(missing.status, 1);
    assert.ok(!existsSync(join(empty, '.fundlix-private')));
  }
  console.log('Three lock modes, bounded wait, killed holders and metadata checks passed', process.platform);
} finally { rmSync(home, { recursive: true, force: true }); }
