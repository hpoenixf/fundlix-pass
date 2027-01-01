// Desktop-only regression. Install the exact same helper under disposable HOME.
import assert from 'node:assert/strict';
import cp, { execFileSync, spawn, spawnSync, execFile } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { linkSync, symlinkSync, existsSync, writeFileSync, readFileSync, unlinkSync, chmodSync, copyFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { channel, preflight, pendingCodex, approve, revoke, lock, sharingAvailable } from '../src/private/grants.mjs';
import { privateDir, token, encode, decode, grantFor, commit, transaction, macPreview } from '../src/private/vault.mjs';
import { registerPrivate } from './dsh/private-session.mjs';
assert.ok(macPreview && process.argv[2]);
const home = realpathSync(mkdtempSync(join(tmpdir(), 'pass-agent-')));
process.env.HOME = home;
const dir = privateDir();
const agent = join(dir, 'PassAgent');
copyFileSync(process.argv[2], agent);
chmodSync(agent, 0o700);
const pass = Buffer.from('only-fixture-test-records');
const id = token(), records = new Map([[id, 'paper kites'], [token(), 'never share this']]);
const bytes = encode(records, pass);
const grant = grantFor(bytes, decode(bytes, pass).keys, id);
transaction(() => commit(bytes, true));
let server;
async function start() {
  server = spawn(agent, ['serve'], {cwd:dir, env:{}});
  const ready = await Promise.race([once(server.stdout,'data'), once(server,'exit')]);
  assert.match(String(ready[0]), /ready/);
  assert.ok(sharingAvailable());
}
async function stop() {
  const exit = once(server,'exit');
  server.kill('SIGKILL');
  await exit;
  server = undefined;
}
try {
  assert.ok(!sharingAvailable());
  const a = channel('codex','thread'), b = channel('opencode','thread'), d = channel('dsh','thread');
  assert.throws(a.request);
  const socket = join(dir, 'pass-agent.sock');
  writeFileSync(socket, bytes, {mode:0o600});
  assert.equal(spawnSync(agent, ['serve'], {cwd:dir, timeout:4000}).status, 1);
  assert.deepEqual(readFileSync(socket),bytes);
  unlinkSync(socket);
  const serviceLock = join(dir, 'agent.lock');
  function refused() {
    const result = spawnSync(agent, ['serve'], { cwd: dir, env: {}, timeout: 4000 });
    assert.equal(result.status, 1);
    assert.ok(!existsSync(socket));
  }
  writeFileSync(serviceLock, '', { mode: 0o600 });
  chmodSync(serviceLock, 0o644);
  refused();
  chmodSync(serviceLock, 0o600);
  const alias = join(dir, 'alias');
  linkSync(serviceLock, alias);
  refused();
  unlinkSync(alias);
  execFileSync('/bin/chmod', ['+a', 'everyone allow read', serviceLock]);
  refused();
  execFileSync('/bin/chmod', ['-N', serviceLock]);
  unlinkSync(serviceLock);
  symlinkSync(join(dir, 'lock'), serviceLock);
  refused();
  unlinkSync(serviceLock);
  await start();
  const host = spawn(process.execPath,['-e','setInterval(()=>{}, 10000)']);
  const bound = channel('codex','short-lived',host.pid);
  const pending = bound.request(), active = bound.request();
  approve(active, grant);
  const gone = once(host, 'exit');
  host.kill('SIGKILL');
  await gone;
  assert.throws(() => preflight(pending));
  assert.throws(() => bound.consume(active));
  const ca = a.request(), cb = b.request(), cd = d.request();
  assert.equal(pendingCodex('thread').code, ca);
  assert.throws(() => pendingCodex('other'));
  const requestTTL = preflight(ca).until - Date.now();
  assert.ok(requestTTL > 170000 && requestTTL <= 180000);
  for (const code of [ca,cb,cd]) approve(code, grant);
  const grantTTL = a.approved(ca) - Date.now();
  assert.ok(grantTTL > 290000 && grantTTL <= 300000);
  assert.throws(() => approve(ca, grant));
  assert.throws(() => pendingCodex('thread'));
  assert.throws(() => channel('codex','foreign').consume(ca));
  assert.throws(() => b.consume(ca));
  assert.throws(() => d.read(ca));
  const spawnSyncOriginal = cp.spawnSync;
  const times = [];
  const calls = [];
  let afterIPC;
  cp.spawnSync = (file, ...args) => {
    calls.push(file);
    const result = spawnSyncOriginal(file, ...args);
    if (file === agent) afterIPC?.();
    return result;
  };
  syncBuiltinESMExports();
  try {
    for (let i = 0; i < 5; i++) {
      calls.length = 0;
      const start = performance.now();
      assert.equal(d.read(cd), 'paper kites');
      times.push(Math.round(performance.now() - start));
      assert.deepEqual(calls, ['/usr/bin/python3', '/usr/bin/codesign', agent]);
    }
    afterIPC = () => writeFileSync(join(home, 'unrelated'), '');
    assert.equal(d.read(cd), 'paper kites');
    afterIPC = () => execFileSync('/bin/chmod', ['+a', 'everyone allow read', dir]);
    try { assert.throws(() => d.read(cd)); }
    finally { execFileSync('/bin/chmod', ['-N', dir]); }
  } finally {
    cp.spawnSync = spawnSyncOriginal;
    syncBuiltinESMExports();
  }
  console.log('DSH synchronous read (ms)', times);
  transaction(() => assert.throws(() => d.read(cd)));
  for (const path of [home, dir, join(dir, 'lock'), join(dir, 'vault'), agent]) {
    execFileSync('/bin/chmod', ['+a', 'everyone allow read', path]);
    try {
      assert.throws(() => d.read(cd));
      assert.throws(() => b.approved(cb));
      assert.throws(() => b.consume(cb));
    } finally { execFileSync('/bin/chmod', ['-N', path]); }
    assert.equal(d.read(cd), 'paper kites');
  }
  assert.ok(revoke(cd));
  assert.throws(() => d.read(cd));
  assert.equal(b.consume(cb), 'paper kites');
  assert.throws(() => b.consume(cb));
  const execute = promisify(execFile);
  const race = await Promise.all(Array.from({length:8}, async () => {
    const r = await execute(process.execPath,['--input-type=module','-e',`
      import {channel} from './src/private/grants.mjs';
      try { console.log(channel('codex','thread').consume(process.argv[1])); } catch {console.log('denied')}
    `,ca]);
    return r.stdout.trim();
  }));
  assert.equal(race.filter(x => x==='paper kites').length, 1);
  assert.equal(race.filter(x => x==='denied').length, 7);
  for (const action of ['revoke','lock']) {
    const pending = a.request();
    const results = await Promise.all(['approve',action].map(async operation => {
      const run = execute(process.execPath, ['--input-type=module','-e',`
        import {approve,revoke,lock} from './src/private/grants.mjs';
        import {readFileSync} from 'node:fs';
        const {code,grant} = JSON.parse(readFileSync(0));
        try { ${operation}(code,grant); console.log('ok') } catch {console.log('denied')}
      `]);
      run.child.stdin.end(JSON.stringify({code:pending,grant}));
      return (await run).stdout.trim();
    }));
    assert.equal(results[1], 'ok');
    assert.throws(() => a.consume(pending));
    assert.throws(() => preflight(pending));
  }
  const one = a.request(), two = b.request();
  approve(one,grant); lock();
  assert.throws(() => a.consume(one));
  assert.throws(() => approve(two,grant));
  let cmd, context;
  registerPrivate({commands:{register(c){cmd=c}},systemPrompt:{context(c){context=c}}});
  const session = {};
  const invoke = rawInput => cmd.handler({agent:{session},rawInput});
  const brief = () => context.text({session});
  const select = () => {
    const code = invoke('request').text.match(/[0-9a-f]{32}/)[0];
    approve(code,grant);
    assert.equal(brief(),'');
    assert.equal(invoke('select').kind,'success');
    assert.match(brief(),/paper kites/);
    return code;
  };
  const lost = select();
  await stop();
  assert.equal(brief(),'');
  assert.equal(invoke('request').kind,'error');
  await start();
  assert.equal(brief(),'');
  assert.equal(revoke(lost),false);
  select();
  server.kill('SIGSTOP');
  const begin = performance.now();
  assert.equal(brief(),'');
  assert.ok(performance.now()-begin < 4500);
  server.kill('SIGCONT');
  assert.equal(brief(),'');
  select();
  server.kill('SIGSTOP');
  assert.equal(invoke('request').kind,'error');
  server.kill('SIGCONT');
  assert.equal(brief(),'');
  const rewritten = select();
  transaction(() => commit(encode(records, pass), false));
  assert.equal(brief(),'');
  assert.equal(revoke(rewritten),false);
  console.log('Desktop agent: deadlines, scope, cancellation, contention, unavailable/stalled/restarted service and rewrite passed');
} finally {
  if (server) await stop();
  rmSync(home,{recursive:true,force:true});
}
