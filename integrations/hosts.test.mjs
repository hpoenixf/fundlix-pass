import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { approve, channel, lock, pendingCodex, revoke } from '../src/private/grants.mjs';
import { commit, decode, encode, grantFor, token, transaction } from '../src/private/vault.mjs';
import { handle } from './codex/hook.mjs';
import { dispatch } from '../src/private/host.mjs';

const event = prompt => ({ hook_event_name: 'UserPromptSubmit', prompt, turn_id: 'turn', session_id: 'same' });
test('Codex ignores prose, refuses subagent markers and limits context', () => {
  let calls = 0;
  const run = () => { calls++; return { text: '纸'.repeat(501) }; };
  const read = event('pass read ' + token());
  assert.deepEqual(handle(event('please pass request'), run), {});
  for (const patch of [{ agent_id: 'child' }, { agent_type: 'reviewer' }, { session_id: '' }, { turn_id: '' }]) {
    assert.equal(handle({ ...read, ...patch }, run).decision, 'block');
  }
  for (const prompt of ['pass read', 'pass read bad', 'pass request extra', ' pass status', 'pass clear\n']) {
    assert.equal(handle(event(prompt), run).decision, 'block');
  }
  assert.equal(calls, 0);
  assert.equal(handle(read, run).decision, 'block');
  assert.equal(calls, 1);
  assert.throws(() => channel('codex', '../bad'));
  assert.throws(() => channel('other', 'same'));
});

function stage(t) {
  const home = mkdtempSync(join(tmpdir(), 'pass-host-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const out = join(home, 'plugins');
  execFileSync(process.execPath, [join(import.meta.dirname, 'build-hosts.mjs'), out]);
  return { out, home };
}
test('standalone host packages require explicit activation', async t => {
  const { out } = stage(t);
  const hook = join(out, 'codex/hook.mjs');
  const disabled = execFileSync(process.execPath, [hook], { env: {}, input: JSON.stringify(event('pass request')) });
  assert.deepEqual(JSON.parse(disabled), {});
  const { default: plugin } = await import(pathToFileURL(join(out, 'opencode/index.mjs')));
  const prior = process.env.FUNDLIX_PASS_PRIVATE;
  delete process.env.FUNDLIX_PASS_PRIVATE;
  try { assert.deepEqual(await plugin(), {}); }
  finally { if (prior !== undefined) process.env.FUNDLIX_PASS_PRIVATE = prior; }
});

test('OpenCode refuses child, missing and mismatched sessions before approval', async t => {
  const { out } = stage(t);
  const { default: plugin } = await import(pathToFileURL(join(out, 'opencode/index.mjs')));
  // Preserve Node's native process.env so os.homedir() follows subsequent test homes.
  for (const [name, value] of Object.entries({ FUNDLIX_PASS_NODE: process.execPath, FUNDLIX_PASS_PRIVATE: '1' })) {
    const prior = process.env[name];
    t.after(() => { if (prior === undefined) delete process.env[name]; else process.env[name] = prior; });
    process.env[name] = value;
  }
  for (const data of [undefined, { id: 'other' }, { id: 'one', parentID: 'root' }]) {
    const { tool } = await plugin({ client: { session: { get: async () => ({ data }) } } });
    assert.equal(await tool.pass_request.execute({}, { sessionID: 'one' }), 'Pass unavailable.');
    assert.equal(await tool.pass_request.execute({ sessionID: 'root' }, { sessionID: 'one' }), 'Pass unavailable.');
  }
});

test('Linux shared vault, separate hosts, one-shot reads, cancellation and global lock',
  { skip: process.env.PASS_ISOLATED_KEYRING !== '1' }, async t => {
    const { home, out } = stage(t);
    for (const [name, value] of Object.entries({ HOME: home, FUNDLIX_PASS_PRIVATE: '1', FUNDLIX_PASS_NODE: process.execPath })) {
      const prior = process.env[name];
      t.after(() => { if (prior === undefined) delete process.env[name]; else process.env[name] = prior; });
      process.env[name] = value;
    }
    assert.equal((await import('node:os')).homedir(), home);
    const pass = Buffer.from('only-test-records'), id = token();
    const bytes = encode(new Map([[id, 'paper kites'], [token(), 'other fixture']]), pass);
    transaction(() => commit(bytes, true));
    const grant = grantFor(bytes, decode(bytes, pass).keys, id);
    const codex = prompt => JSON.parse(execFileSync(process.execPath, [join(out, 'codex/hook.mjs')], {
      input: JSON.stringify(event(prompt))
    }));
    const { default: plugin } = await import(pathToFileURL(join(out, 'opencode/index.mjs')));
    const pluginInstance = await plugin({ client: { session: {
      get: async ({ path }) => ({ data: { id: path.id } })
    } } });
    const { tool } = pluginInstance;
    const oc = (action, sessionID = 'same') => tool['pass_' + action].execute({}, { sessionID, ask: async () => {} });
    const codeOf = text => text.match(/share ([a-f0-9]{32})/)[1];
    const a = codeOf(codex('pass request').reason);
    const b = codeOf(await oc('request'));
    assert.equal(pendingCodex('same').code, a);
    assert.throws(() => pendingCodex('other'));
    for (const code of [a, b]) approve(code, grant);
    assert.throws(() => pendingCodex('same'));
    assert.throws(() => approve(a, grant));
    for (const [host, code] of [['codex', b], ['opencode', a]]) {
      assert.throws(() => dispatch(host, 'same', 'read', code));
      assert.throws(() => dispatch(host, 'same', 'clear', code));
      assert.throws(() => channel('dsh', 'same').read(code));
    }
    assert.throws(() => dispatch('codex', 'other', 'read', a));
    assert.doesNotMatch(await oc('read', 'other'), /paper kites/);
    assert.doesNotMatch(await oc('status'), /paper kites/);
    const read = 'pass read ' + a;
    const text = codex(read).hookSpecificOutput.additionalContext;
    assert.match(text, /paper kites/);
    assert.doesNotMatch(text, /other fixture/);
    assert.equal(codex(read).decision, 'block');
    assert.match(await oc('read'), /paper kites/);
    assert.doesNotMatch(await oc('read'), /paper kites/);
    // Competing processes must not both receive the same one-shot record.
    const stale = codeOf(codex('pass request').reason);
    assert.equal(pendingCodex('same').code, stale);
    assert.ok(revoke(stale));
    assert.throws(() => pendingCodex('same'));
    const race = codeOf(codex('pass request').reason);
    assert.equal(pendingCodex('same').code, race);
    approve(race, grant);
    const attempts = await Promise.all(Array.from({ length: 8 }, async () => {
      const run = promisify(execFile)(process.execPath, [join(out, 'codex/hook.mjs')], { timeout: 15000 });
      run.child.stdin.end(JSON.stringify(event('pass read ' + race)));
      return JSON.parse((await run).stdout);
    }));
    assert.equal(attempts.filter(r => r.hookSpecificOutput?.additionalContext.includes('paper kites')).length, 1);
    assert.equal(attempts.filter(r => r.decision === 'block').length, 7);

    const pending = codeOf(await oc('request'));
    approve(pending, grant);
    const denied = await tool.pass_read.execute({}, { sessionID: 'same', ask: async () => { throw Error(); } });
    assert.doesNotMatch(denied, /paper kites/);
    const wait = Promise.withResolvers(), waitStarted = Promise.withResolvers();
    const reading = tool.pass_read.execute({}, { sessionID: 'same', ask: () => { waitStarted.resolve(); return wait.promise; } });
    await waitStarted.promise;
    const cleared = await oc('clear');
    wait.resolve();
    assert.doesNotMatch(await reading, /paper kites/);
    assert.equal(revoke(pending), false);
    assert.doesNotMatch(cleared, /unavailable/);

    const abandoned = codeOf(await oc('request'));
    approve(abandoned, grant);
    const deleted = Promise.withResolvers(), deletedStarted = Promise.withResolvers();
    const late = tool.pass_read.execute({}, { sessionID: 'same', ask: () => { deletedStarted.resolve(); return deleted.promise; } });
    await deletedStarted.promise;
    await pluginInstance.event({ event: { type: 'session.deleted', properties: { info: { id: 'same' } } } });
    deleted.resolve();
    assert.doesNotMatch(await late, /paper kites/);
    assert.equal(revoke(abandoned), false);

    for (const stop of [revoke, lock, code => channel('codex', 'same').clear(code)]) {
      const code = codeOf(codex('pass request').reason);
      approve(code, grant);
      stop(code);
      assert.equal(codex('pass read ' + code).decision, 'block');
    }
  });

test('DSH feedback survives a late mount, is scoped and follows the reply locale', async () => {
  const { runInNewContext } = await import('node:vm');
  const { readFileSync } = await import('node:fs');
  let mount, send, dispose, state, listener;
  const timers = new Set();
  const react = {
    createElement: (kind, props, ...children) => ({ kind, props, children }),
    useState: () => [state, value => { state = value; }],
    useEffect(fn, deps) { if (typeof deps[0] === 'string') listener = fn(); }
  };
  const ctx = {
    effect(fn) { dispose = fn(); },
    on(name, fn) { send = fn; },
    slots: { inject(name, fn) { fn(); }, register(meta, fn) { mount = fn; } }
  };
  runInNewContext(readFileSync(new URL('./dsh/client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load(plugin) { plugin.factory(() => react).apply(ctx); } } },
    navigator: { language: 'zh-CN' },
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  });
  send('one', 'pass', { text: 'Waiting for approval' });
  const render = id => mount({ sessionId: id });
  assert.equal(render('two'), null);
  listener();
  assert.equal(render('one'), null);
  listener();
  const panel = render('one');
  const button = panel.children[0].children[1];
  assert.equal(button.children[0], 'Hide');
  button.props.onClick();
  listener();
  assert.equal(render('one'), null);
  send('two', 'pass', { text: '等待批准' });
  dispose();
  assert.equal(timers.size, 0);
});
