import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseJson, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { syntheticPassOptions } from '../src/synthetic.mjs';
import { memory, member, other, owner, workspace, newRequest, read } from './fixtures.mjs';

const rejects = (fn, code) => assert.throws(fn, (e) => e.code === code);
const textJson = (s, code) => parseJson(Buffer.from(s), 16384, code);
const image = (d) =>
  readdirSync(d)
    .sort()
    .map((name) => [name, sha256(readFileSync(join(d, name)))]);
const open = (dir) => openPass(syntheticPassOptions(dir, owner));
function twoVaults(t) {
  const root = workspace(t),
    selected = join(root, 'selected'),
    replacement = join(root, 'replacement'),
    moved = join(root, 'moved');
  for (const dir of [selected, replacement])
    initPass(syntheticPassOptions(dir, owner), { members: [member, other] });
  const a = open(selected),
    b = open(replacement);
  const original = a.create(newRequest(0, 'original', memory('fixture: first vase')));
  const independent = b.create(newRequest(0, 'independent', memory('fixture: second vase')));
  return { selected, replacement, moved, a, b, original, independent };
}
function replace(f) {
  renameSync(f.selected, f.moved);
  renameSync(f.replacement, f.selected);
}

test('strict JSON rejects repeated decoded member names at every nested level, not valid unrelated keys or escaped text', () => {
  for (const s of [
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    '{"outer":[{"x":"first","x":"second"}]}',
    '{"\\uD83D\\uDE00":1,"😀":2}',
    '{"nested":{"__proto__":1,"\\u005f_proto__":2}}'
  ])
    rejects(() => textJson(s), 'PASS_INVALID_JSON');
  const data = {
    outer: [{ a: 1 }, { a: 2 }],
    nested: { a: 3, A: 4 },
    string: 'escaped "} [ : \\ " and key: value',
    number: 0.25,
    boolean: true
  };
  assert.deepEqual(textJson(JSON.stringify(data, null, 2)), data);
  assert.deepEqual(textJson('{"a":1,"b":{"a":2},"c":[{"a":3}]}'), {
    a: 1,
    b: { a: 2 },
    c: [{ a: 3 }]
  });
  assert.deepEqual(textJson('{"\\u0061":1,"A":2,"n":1e3}'), { a: 1, A: 2, n: 1000 });
  rejects(() => textJson('{"field":1,"field":2}', 'PASS_INTEGRITY'), 'PASS_INTEGRITY');
});

test('CLI rejects ambiguous input without creating or changing a vault', (t) => {
  const root = workspace(t),
    absent = join(root, 'absent'),
    existing = join(root, 'existing');
  function call(dir, command, stdin) {
    return spawnSync(
      process.execPath,
      ['src/cli.mjs', '--synthetic', '--vault', dir, '--owner', owner, command],
      { input: stdin, encoding: 'utf8', timeout: 10000 }
    );
  }
  const bad = call(
    absent,
    'init',
    '{"members":["fixture-member-main"],"m\\u0065mbers":["fixture-member-other"]}'
  );
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.deepEqual(JSON.parse(bad.stderr), {
    schemaVersion: 'fundlix-pass-error@1',
    code: 'PASS_INVALID_JSON'
  });
  assert.equal(existsSync(absent), false);
  initPass(syntheticPassOptions(existing, owner), { members: [member] });
  const before = image(existing);
  const example = JSON.parse(readFileSync('examples/fixture-conversation-preview.json', 'utf8'));
  const ambiguous = JSON.stringify(example).replace(
    '"assertion":"explicit"',
    '"assertion":"unknown","asserti\\u006fn":"explicit"'
  );
  const preview = call(existing, 'preview-extraction', ambiguous);
  assert.equal(preview.status, 1);
  assert.equal(preview.stdout, '');
  assert.equal(JSON.parse(preview.stderr).code, 'PASS_INVALID_JSON');
  assert.deepEqual(image(existing), before);
});

test('MCP rejects ambiguous frames without a guessed ID and preserves readable IDs on invalid requests', (t) => {
  const f = twoVaults(t);
  const id = f.original.changes[0].recordId;
  const before = image(f.selected);
  const frames =
    [
      '{"jsonrpc":"2.0","id":"","method":"ping"}',
      '{"jsonrpc":"2.0","id":17,"method":3}',
      '{"jsonrpc":"2.0","id":"fixture-bad","method":"ping","unknown":1}',
      '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"fixture-client","version":"1"}}}',
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"other-tool","n\\u0061me":"read_context"}}',
      '{"jsonrpc":"2.0","id":3,"id":4,"method":"tools/call","params":{"name":"read_context"}}',
      '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read_context","arguments":{}}}'
    ].join('\n') + '\n';
  const r = spawnSync(
    process.execPath,
    [
      'src/mcp/stdio.mjs',
      '--synthetic',
      '--vault',
      f.selected,
      '--owner',
      owner,
      '--member',
      member,
      '--record',
      id
    ],
    { input: frames, encoding: 'utf8', timeout: 10000 }
  );
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const response = r.stdout
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(response.length, 7);
  assert.deepEqual(response[0], { jsonrpc: '2.0', id: '', result: {} });
  assert.deepEqual(
    response.slice(1, 3).map((r) => [r.id, r.error.code]),
    [
      [17, -32600],
      ['fixture-bad', -32600]
    ]
  );
  assert.equal(response[3].id, 1);
  for (const err of response.slice(4, 6)) {
    assert.equal(err.error.code, -32700);
    assert.equal(Object.hasOwn(err, 'id'), false);
    assert.equal(Object.hasOwn(err, 'result'), false);
  }
  assert.equal(response[6].id, 5);
  assert.deepEqual(response[6].result.structuredContent, open(f.selected).read(read(id)));
  assert.deepEqual(image(f.selected), before);
});

test('ordinary path replacement invalidates an existing vault binding, but both independent cold opens preserve their own records and receipts', (t) => {
  const f = twoVaults(t),
    beforeA = image(f.selected),
    beforeB = image(f.replacement);
  replace(f);
  rejects(() => f.a.verify(), 'PASS_UNSAFE_STORAGE');
  rejects(
    () => f.a.list({ members: [member], kind: 'memory', includeDeleted: false }),
    'PASS_UNSAFE_STORAGE'
  );
  rejects(
    () => f.a.create(newRequest(1, 'must-not-write', memory('fixture: another vase'))),
    'PASS_UNSAFE_STORAGE'
  );
  rejects(() => f.a.receipt({ operationId: 'original' }), 'PASS_UNSAFE_STORAGE');
  assert.deepEqual(image(f.moved), beforeA);
  assert.deepEqual(image(f.selected), beforeB);
  assert.deepEqual(open(f.moved).receipt({ operationId: 'original' }), f.original);
  assert.deepEqual(open(f.selected).receipt({ operationId: 'independent' }), f.independent);
  assert.equal(open(f.selected).receipt({ operationId: 'original' }), null);
  assert.equal(open(f.moved).verify().generation, 1);
});

test('path replacement immediately after actual hard-link publication is unknown, with original cold receipt and untouched replacement', (t) => {
  const f = twoVaults(t);
  const request = newRequest(1, 'moved-after-link', memory('fixture: completed vase'));
  // An independent same-scope copy can legitimately have accepted exactly
  // this operation too. Its receipt is not the receipt of the selected vault.
  const independentReceipt = f.b.create(request);
  const beforeB = image(f.replacement);
  // Hook the same real publication primitive as the existing crash test. The
  // fixture moves two disposable local directories at the exact boundary; no
  // application test hooks, external accounts or production files.
  const script = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const actualLink=fs.linkSync;
    fs.linkSync=(a,b)=>{
      const result=actualLink(a,b);
      if(b.endsWith('generation-000002.sealed')){
        fs.renameSync(${JSON.stringify(f.selected)},${JSON.stringify(f.moved)});
        fs.renameSync(${JSON.stringify(f.replacement)},${JSON.stringify(f.selected)});
      }
      return result;
    };
    syncBuiltinESMExports();
    const {openPass}=await import(${JSON.stringify(new URL('../src/service/pass.mjs', import.meta.url).href)});
    const {syntheticPassOptions}=await import(${JSON.stringify(new URL('../src/synthetic.mjs', import.meta.url).href)});
    try{
      const result=openPass(syntheticPassOptions(${JSON.stringify(f.selected)},${JSON.stringify(owner)})).create(${JSON.stringify(request)});
      process.stdout.write(JSON.stringify(result));
    }catch(e){process.stderr.write(JSON.stringify({code:e.code}));process.exitCode=e.code==='PASS_OUTCOME_UNKNOWN'?3:1}
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    timeout: 10000
  });
  assert.equal(r.status, 3, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(JSON.parse(r.stderr).code, 'PASS_OUTCOME_UNKNOWN');
  assert.deepEqual(image(f.selected), beforeB);
  assert.deepEqual(
    open(f.selected).receipt({ operationId: request.operationId }),
    independentReceipt
  );
  const original = open(f.moved);
  const receipt = original.receipt({ operationId: request.operationId });
  assert.equal(receipt.generation, 2);
  assert.notEqual(receipt.changes[0].recordId, independentReceipt.changes[0].recordId);
  assert.equal(
    original.read(read(receipt.changes[0].recordId)).value.text,
    request.input.value.text
  );
  assert.deepEqual(original.create(request), receipt);
  assert.equal(original.verify().generation, 2);
});

test('path replacement after stage fsync but before link is refused without publishing an operation in either vault', (t) => {
  const f = twoVaults(t),
    beforeB = image(f.replacement);
  const request = newRequest(1, 'moved-before-link', memory('fixture: staged vase'));
  const script = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const actualSync=fs.fsyncSync;
    let moved=false;
    fs.fsyncSync=(fd)=>{
      actualSync(fd);
      if(!moved && fs.fstatSync(fd).isFile()){
        moved=true;
        fs.renameSync(${JSON.stringify(f.selected)},${JSON.stringify(f.moved)});
        fs.renameSync(${JSON.stringify(f.replacement)},${JSON.stringify(f.selected)});
      }
    };
    syncBuiltinESMExports();
    const {openPass}=await import(${JSON.stringify(new URL('../src/service/pass.mjs', import.meta.url).href)});
    const {syntheticPassOptions}=await import(${JSON.stringify(new URL('../src/synthetic.mjs', import.meta.url).href)});
    try{
      const result=openPass(syntheticPassOptions(${JSON.stringify(f.selected)},${JSON.stringify(owner)})).create(${JSON.stringify(request)});
      process.stdout.write(JSON.stringify(result));
    }catch(e){process.stderr.write(JSON.stringify({code:e.code}));process.exitCode=e.code==='PASS_OUTCOME_UNKNOWN'?3:1}
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    timeout: 10000
  });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(JSON.parse(r.stderr).code, 'PASS_UNSAFE_STORAGE');
  assert.deepEqual(image(f.selected), beforeB);
  assert.equal(open(f.selected).receipt({ operationId: request.operationId }), null);
  const original = open(f.moved);
  assert.equal(original.receipt({ operationId: request.operationId }), null);
  assert.deepEqual(original.receipt({ operationId: 'original' }), f.original);
  assert.equal(original.verify().generation, 1);
});
