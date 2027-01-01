import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, symlinkSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { approve, channel, lock, pendingCodex, revoke } from '../src/private/grants.mjs';
import { commit, decode, encode, grantFor, token, transaction, readBytes } from '../src/private/vault.mjs';
import { handle } from './codex/hook.mjs';
import { contextText } from '../src/private/delivery.mjs';
import { createHash } from 'node:crypto';
import { dispatch } from '../src/private/host.mjs';

const event = prompt => ({ hook_event_name: 'UserPromptSubmit', prompt, turn_id: 'turn', session_id: 'same' });
test('Codex ignores prose, refuses subagent markers and limits context', () => {
  for (const prompt of ['Pass request to the backend service please', 'pass status of the build to slack']) {
    assert.deepEqual(handle(event(prompt)), {});
  }
  const id = token();
  const sample = '纸"\\';
  const exact = contextText(sample + 'a'.repeat(1500 - Buffer.byteLength(contextText(sample))));
  assert.equal(Buffer.byteLength(exact), 1500);
  const accepted = handle(event('pass read ' + id + ' \t'), (_host, _session, action, code) => {
    assert.equal(action, 'read');
    assert.equal(code, id);
    return { text: exact };
  });
  assert.equal(accepted.hookSpecificOutput.additionalContext, exact);
  assert.match(handle(event('pass read ' + id + ' more text')).reason, /Use pass/);
  assert.match(handle(event('pass read ' + id), () => ({ text: exact + '!' })).reason, /consumed/);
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
  for (const [name, value] of Object.entries({ FUNDLIX_PASS_NODE: process.execPath, FUNDLIX_PASS_PRIVATE: '1', FUNDLIX_PASS_LANG: 'en' })) {
    const prior = process.env[name];
    t.after(() => { if (prior === undefined) delete process.env[name]; else process.env[name] = prior; });
    process.env[name] = value;
  }
  const instance = await plugin();
  for (const info of [undefined, {}, { id: 42 }, { id: '../' }]) {
    await instance.event({ event: { type: 'session.deleted', properties: { info } } });
  }
  await instance.event({});
  process.env.FUNDLIX_PASS_LANG = 'zh';
  assert.match(await instance.tool.pass_clear.execute({}, { sessionID: 'one' }), /本会话/);
  assert.match((await plugin()).tool.pass_read.description, /读取/);
  process.env.FUNDLIX_PASS_LANG = 'en';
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
    const name = 'pass-receipt-' + createHash('sha256').update('codex\0same').digest('hex').slice(0, 32);
    const receipt = () => spawnSync('/usr/bin/keyctl', ['search', '@s', 'user', name]).status;
    const access = channel('codex', 'same');
    for (const stop of [revoke, access.clear, code => approve(code, grant)]) {
      const older = access.request(), latest = access.request();
      stop(older);
      assert.equal(receipt(), 0);
      assert.equal(pendingCodex('same').code, latest);
      stop(latest);
      assert.equal(receipt(), 1);
      revoke(older);
      revoke(latest);
    }
    const expired = codeOf(await oc('request'));
    assert.ok(revoke(expired));
    assert.match(await oc('clear'), /already inactive|已失效/);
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
    assert.deepEqual(readBytes(), bytes, 'authorization/read/revocation never rewrites the original vault');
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

test('Codex hook runs through directory and file links, imports quietly and reports missing runtime', t => {
  const { out, home } = stage(t);
  const dir = join(home, 'linked');
  const file = join(home, 'hook.mjs');
  symlinkSync(out, dir);
  symlinkSync(join(dir, 'codex/hook.mjs'), file);
  const input = JSON.stringify(event('pass read bad'));
  const env = { FUNDLIX_PASS_PRIVATE: '1', PLUGIN_ROOT: join(dir, 'codex') };
  for (const path of [file, join(dir, 'codex/hook.mjs')]) {
    assert.deepEqual(JSON.parse(execFileSync(process.execPath, [path], { env: {}, input })), {});
    assert.match(JSON.parse(execFileSync(process.execPath, [path], { env, input })).reason, /Use pass/);
    const imported = 'await import(process.argv[1]); process.stdout.write((await import("node:fs")).readFileSync(0))';
    assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', imported, path], { env, input }).toString(), input);
  }
  const { command } = JSON.parse(readFileSync(join(dir, 'codex/hooks/hooks.json'))).hooks.UserPromptSubmit[0].hooks[0];
  const run = overrides => JSON.parse(execFileSync('/bin/sh', ['-c', command], { env: { ...env, ...overrides }, input }));
  for (const path of [undefined, 'node', file]) {
    const result = run({ FUNDLIX_PASS_NODE: path });
    assert.equal(result.decision, 'block');
    assert.match(result.systemMessage, /FUNDLIX_PASS_NODE/);
  }
  assert.match(run({ FUNDLIX_PASS_NODE: process.execPath }).reason, /Use pass/);
});

test('OpenCode retries an unconfirmed clear without allowing a read or a new request', async t => {
  const { home, out } = stage(t);
  const worker = join(out, 'opencode/worker.mjs');
  const id = token();
  writeFileSync(worker, 'console.log(JSON.stringify({code:"' + id + '",text:"issued"}))');
  const script = `
    import assert from 'node:assert/strict';
    import { writeFileSync } from 'node:fs';
    import plugin from './plugins/opencode/index.mjs';
    const { tool } = await plugin({client:{session:{get:async () => ({data:{id:'one'}})}}});
    const run = action => tool['pass_' + action].execute({}, {sessionID:'one'});
    assert.equal(await run('request'), 'issued');
    writeFileSync('plugins/opencode/worker.mjs','process.exit(1)');
    assert.match(await run('clear'), /unconfirmed/);
    for (const action of ['read','request']) assert.match(await run(action), /Retry pass_clear/);
    writeFileSync('plugins/opencode/worker.mjs', 'import fs from "node:fs"; console.log(JSON.stringify({text:JSON.parse(fs.readFileSync(0)).code}))');
    assert.equal(await run('clear'), '${id}');
    assert.match(await run('status'), /No Pass/);
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: home, env: { HOME: home, FUNDLIX_PASS_NODE: process.execPath, FUNDLIX_PASS_PRIVATE: '1', FUNDLIX_PASS_LANG: 'en' }
  });
});

test('OpenCode 2 requires matching native permission and form, and releases interrupted operations', async t => {
  const { out, home } = stage(t);
  const { default: plugin } = await import(pathToFileURL(join(out, 'opencode/server.js')));
  for (const [name, value] of Object.entries({ HOME: home, FUNDLIX_PASS_NODE: process.execPath, FUNDLIX_PASS_LANG: 'en', FUNDLIX_PASS_PRIVATE: '1' })) {
    const prior = process.env[name];
    t.after(() => { if (prior === undefined) delete process.env[name]; else process.env[name] = prior; });
    process.env[name] = value;
  }
  const log = join(home, 'calls');
  writeFileSync(join(out, 'opencode/worker.mjs'), `
    import { appendFileSync, readFileSync } from 'node:fs';
    const {action, session} = JSON.parse(readFileSync(0));
    appendFileSync(process.env.HOME + '/calls', session + ' ' + action + '\\n');
    console.log(JSON.stringify({code:'fixture',text:action}));
  `);
  const { Readable } = await import('node:stream');
  const events = new Readable({ objectMode: true, read() {} });
  const tools = {};
  let hook, ask;
  const info = { id: 'first', time: {} };
  let lookup = () => info;
  const dispose = await plugin.setup({
    event: { subscribe: () => events },
    permission: { hook: (name, fn) => { assert.equal(name, 'evaluate'); hook = fn; } },
    session: { get: () => lookup() },
    tool: { transform: fn => fn({
      get: name => name === 'question' && { execute: (...args) => ask(...args) },
      add: tool => { tools[tool.name] = tool; }
    }) }
  });
  t.after(() => events.destroy());
  let seq = 0;
  const run = async (name, input = {}) => (await tools['pass_'+name].execute(input, {
    sessionID: 'first', id: 'call-'+ ++seq, messageID: 'message-'+seq, agent: 'build'
  })).content;
  const emit = (type, data = {}) => events.push({ type, data: { sessionID: 'first', ...data } });
  const interrupt = () => emit('session.execution.interrupted');
  for (const data of [{ ...info, parentID: 'p' }, { ...info, fork: {} }, { ...info, time: { archived: 1 } }, { id: 'first' }, { ...info, id: 'other' }]) {
    lookup = () => data;
    assert.match(await run('request'), /unavailable/);
  }
  const blocked = Promise.withResolvers();
  lookup = () => blocked.promise;
  const early = run('request');
  interrupt();
  assert.match(await early, /unavailable/);
  blocked.resolve(info);
  lookup = () => info;
  assert.equal(await run('request'), 'request');
  assert.match(await run('read', { sessionID: 'other' }), /unavailable/);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const yes = { output: { answers: [['Allow once']] } };
  function confirm(change = {}) {
    return async (_, call) => {
      const source = { type: 'tool', messageID: call.messageID, id: call.id };
      const event = { sessionID: call.sessionID, action: 'question', source, effect: 'allow' };
      hook(event);
      if (event.effect !== 'ask') return {};
      emit('permission.asked', { ...event, id: 'per_test', ...change.request });
      emit('permission.replied', { requestID: 'per_test', reply: 'once', ...change.reply });
      await tick();
      return change.answer ?? yes;
    };
  }
  for (const change of [
    { request: { action: 'other' } }, { request: { source: { id: 'other' } } },
    { reply: { requestID: 'other' } }, { reply: { sessionID: 'other' } },
    { reply: { reply: 'always' } }, { reply: { reply: 'reject' } },
    { answer: { output: { answers: [['Deny']] } } }
  ]) {
    ask = confirm(change);
    assert.match(await run('read'), /cancelled/);
  }
  ask = async () => yes;
  assert.match(await run('read'), /cancelled/);
  const old = Promise.withResolvers(), started = Promise.withResolvers();
  ask = async (_, call) => { started.resolve(call); return old.promise; };
  const read = run('read');
  const call = await started.promise;
  for (const override of [{ effect: 'deny' }, { sessionID: 'other' }, { action: 'shell' }, { source: {} }]) {
    const event = { action: 'question', sessionID: 'first', source: { ...call, type: 'tool' }, effect: 'allow', ...override };
    hook(event);
    assert.equal(event.effect, override.effect ?? 'allow');
  }
  assert.match(await run('read'), /unavailable/);
  interrupt();
  assert.match(await read, /cancelled/);
  assert.equal(readFileSync(log, 'utf8'), 'first request\n');
  ask = confirm();
  assert.equal(await run('read'), 'read');
  old.resolve(yes);
  assert.match(await run('read'), /No Pass request/);
  assert.equal(await run('request'), 'request');
  await dispose();
  assert.match(await run('request'), /unavailable/);
  assert.equal(readFileSync(log, 'utf8'), 'first request\nfirst read\nfirst request\nfirst clear\n');
});

test('OpenCode 2 refreshes only the Pass form without answering it', async t => {
  const { out } = stage(t);
  const { default: plugin } = await import(pathToFileURL(join(out, 'opencode/tui.js')));
  let created;
  const calls = [];
  const dispose = plugin.setup({ data: {
    on(name, callback) {
      assert.equal(name, 'form.created');
      created = callback;
      return () => { created = null; };
    },
    session: { form: {
      invalidate: id => calls.push(['invalidate', id]),
      sync: async id => calls.push(['sync', id])
    } }
  } });
  for (const title of ['Other question', 'Pass · pass_read']) {
    created({ data: { form: { sessionID: 'first', fields: [{ title }], metadata: { kind: 'question' } } } });
  }
  assert.deepEqual(calls, [['invalidate', 'first'], ['sync', 'first']]);
  dispose();
  assert.equal(created, null);
});
