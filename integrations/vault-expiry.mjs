// Explicit wall-clock qualification. Do not alter the system clock or TTLs.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, copyFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { channel, approve, preflight, sharingAvailable } from '../src/private/grants.mjs';
import { privateDir, token, encode, decode, grantFor, commit, transaction, macPreview } from '../src/private/vault.mjs';
assert.ok(macPreview && process.argv[2]);
const home = realpathSync(mkdtempSync(join(tmpdir(), 'pass-expiry-')));
process.env.HOME = home;
const dir = privateDir(), helper = join(dir, 'PassAgent');
copyFileSync(process.argv[2],helper);
chmodSync(helper,0o700);
const server = spawn(helper,['serve'],{cwd:dir,env:{}});
try {
  assert.match(String((await Promise.race([once(server.stdout,'data'),once(server,'exit')]))[0]), /ready/);
  const id = token(), pass = Buffer.from('disposable-test-data');
  const bytes = encode(new Map([[id, 'kite']]), pass);
  transaction(() => commit(bytes, true));
  const access = channel('opencode','fixture',process.pid);
  const grant = grantFor(bytes,decode(bytes,pass).keys,id);
  const pending = access.request(), active = access.request();
  approve(active,grant);
  const end = access.approved(active);
  const until = preflight(pending).until;
  await wait(until - Date.now() + 1000);
  assert.equal(access.approved(active),end);
  assert.throws(() => approve(pending,grant));
  assert.equal(access.clear(pending),false);
  const fresh = access.request();
  assert.ok(fresh !== pending);
  console.log('Real 180-second request expired. Fresh request succeeded.');
  await wait(end - Date.now() + 1000);
  assert.ok(sharingAvailable());
  assert.throws(() => access.consume(active));
  assert.equal(access.clear(active),false);
  approve(fresh,grant);
  assert.equal(access.consume(fresh),'kite');
  console.log('Real 300-second grant expired. Reapproval and one read succeeded.');
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    const closed = once(server, 'exit');
    server.kill();
    await closed;
  }
  rmSync(home,{recursive:true,force:true});
}
