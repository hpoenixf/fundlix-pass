import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { previewReference, searchReferences } from '../src/domain/references.mjs';
import { openPass } from '../src/service/pass.mjs';
import { syntheticPassOptions } from '../src/synthetic.mjs';
import { fixture, workspace, owner, member, other, provenance, newRequest, read, memory, importInto } from './fixtures.mjs';

const value = {
  title: 'fixture: contextual reading notes',
  url: 'https://example.com/fixture-context',
  note: 'fixture: revisit these notes',
  tags: ['fixture-tag-agent', 'fixture-tag-reading']
};
const reference = (v = value, memberId = member, source = provenance) =>
  ({ kind: 'reference', memberId, provenance: source, value: v });
const search = (pass, members, titleContains = null, tag = null) =>
  searchReferences(pass, { members, titleContains, tag });

test('reference CRUD uses the original owner-scope, duplicate preview, revisions and selected portable history', t => {
  const vault = fixture(t), receiver = fixture(t);
  const first = previewReference(vault.pass, reference());
  assert.equal(first.status, 'new');
  assert.equal(first.expectedGeneration, 0);
  assert.equal(vault.pass.verify().generation, 0);

  const receipt = vault.pass.create(newRequest(first.expectedGeneration, 'save-link', reference()));
  const id = receipt.changes[0].recordId, old = vault.pass.read(read(id));
  assert.equal(old.kind, 'reference');
  assert.deepEqual(old.value, value);
  assert.deepEqual(vault.pass.receipt({ operationId: 'save-link' }), receipt);
  const duplicate = previewReference(vault.pass, reference());
  assert.equal(duplicate.status, 'duplicate-url');
  assert.equal(duplicate.matches[0].state, 'same-value');
  assert.equal(duplicate.matches[0].recordId, id);
  assert.equal(duplicate.matches[0].sha256, old.sha256);
  assert.equal(previewReference(vault.pass,
    reference({ ...value, url: 'http://example.com/fixture-context' })).status, 'new');

  const changed = reference({ ...value, note: 'fixture: revised reading note', tags: ['fixture-tag-reading'] },
    member, { ...provenance, asOf: '2026-02-01' });
  const reviewed = previewReference(vault.pass, changed);
  assert.equal(reviewed.matches[0].state, 'different-value');
  assert.equal(reviewed.matches[0].value.note, value.note);
  assert.equal(vault.pass.verify().generation, 1);
  vault.pass.update({ operationId: 'edit-link', expectedGeneration: reviewed.expectedGeneration,
    recordId: id, expectedSha256: reviewed.matches[0].sha256, input: changed });
  const updated = vault.pass.read(read(id));
  assert.equal(updated.revision, 2);
  assert.equal(updated.previousSha256, old.sha256);
  assert.deepEqual(updated.value, changed.value);
  assert.deepEqual(vault.pass.read(read(id, member, 1)), old);
  assert.equal(previewReference(vault.pass, reference(value, other)).status, 'new');
  const otherReceipt = vault.pass.create(newRequest(2, 'other-member-link', reference(value, other)));
  const otherId = otherReceipt.changes[0].recordId;
  assert.deepEqual(search(vault.pass, [member], 'CONTEXTUAL').map(r => r.recordId), [id]);
  assert.deepEqual(search(vault.pass, [member], null, 'fixture-tag-agent'), []);
  assert.deepEqual(search(vault.pass, [member, other], null, 'fixture-tag-agent').map(r => r.recordId), [otherId]);
  assert.deepEqual(search(vault.pass, [member], 'context', 'fixture-tag-reading').map(r => r.recordId), [id]);
  assert.equal(vault.pass.verify().generation, 3);

  // A reference is not silently admitted to the selected memory startup prompt.
  assert.throws(() => vault.pass.startupBriefing({ memberId: member,
    records: [{ recordId: id, expectedSha256: updated.sha256 }], format: 'json' }),
    { code: 'PASS_BRIEFING_INELIGIBLE' });
  const selected = vault.pass.exportRecords({ members: [member], recordIds: [id] });
  assert.equal(selected.records.length, 2);
  assert.deepEqual(selected.records.map(r => r.value.note), [old.value.note, updated.value.note]);
  assert.equal(selected.records.some(r => r.recordId === otherId), false);
  const imported = importInto(receiver.pass, selected, 'sync-link');
  assert.equal(imported.receipt.result, 'committed');
  assert.deepEqual(receiver.pass.read(read(id)), updated);
  assert.deepEqual(receiver.pass.read(read(id, member, 1)), old);

  const tombstone = vault.pass.remove({ operationId: 'delete-link', expectedGeneration: 3,
    memberId: member, recordId: id, expectedSha256: updated.sha256 });
  assert.equal(tombstone.changes[0].status, 'deleted');
  assert.deepEqual(search(vault.pass, [member], 'context'), []);
  assert.equal(vault.pass.read(read(id, member, 1)).value.note, old.value.note);
  assert.equal(vault.pass.verify().generation, 4);
});

test('fixture URLs and text refuse private destinations, credentials, query strings and invalid values without writes', t => {
  const vault = fixture(t);
  const invalidUrls = [
    'file:///fixture-context', 'javascript:fixture-context', 'ftp://example.com/fixture-context',
    'https://localhost/fixture-context', 'https://127.0.0.1/fixture-context',
    'https://example.com.evil.invalid/fixture-context', 'https://example.com@evil.invalid/fixture-context',
    'https://demo:placeholder@example.com/fixture-context', 'https://example.com:443/fixture-context',
    'https://example.com/fixture-context?auth=demo', 'https://example.com/fixture-context#demo',
    'https://example.com/fixture-%63ontext', 'https://EXAMPLE.COM/fixture-context',
    'https://example.com/fixture-context\n', 'https://example.com/fixture-password',
    'https://example.com/fixture-1234567', 'https://example.com/fixture-123456789012345678901234'
  ];
  for (const url of invalidUrls) {
    const input = reference({ ...value, url });
    assert.throws(() => previewReference(vault.pass, input), { code: 'PASS_SYNTHETIC_ONLY' });
    assert.throws(() => vault.pass.create(newRequest(0, 'bad-link', input)),
      { code: 'PASS_SYNTHETIC_ONLY' });
  }
  for (const v of [
    { ...value, title: 'not a fixture' }, { ...value, note: 'fixture: password placeholder' },
    { ...value, note: 'fixture: https://example.com/fixture-other' },
    { ...value, tags: ['fixture-tag-agent','fixture-tag-agent'] }, { ...value, tags: ['fixture-tag-secret'] },
    { ...value, tags: ['agent'] }, { ...value, tags: Array.from({length: 9}, (_, i) => 'fixture-tag-' + i) },
    { ...value, token: 'placeholder' }
  ]) assert.throws(() => vault.pass.create(newRequest(0, 'bad-value', reference(v))), /PASS_/u);
  assert.throws(() => vault.pass.create(newRequest(0, 'memory-link', memory('fixture: https://example.com/fixture-context'))),
    { code: 'PASS_SYNTHETIC_ONLY' });
  assert.throws(() => vault.pass.create(newRequest(0, 'credential', { ...reference(), kind: 'credential' })),
    { code: 'PASS_UNSUPPORTED_RECORD_KIND' });
  assert.throws(() => previewReference(vault.pass, reference(value, 'fixture-member-foreign')),
    { code: 'PASS_SCOPE_DENIED' });
  assert.throws(() => search(vault.pass, ['fixture-member-foreign'], 'context'), { code: 'PASS_SCOPE_DENIED' });
  assert.throws(() => search(vault.pass, [member]), { code: 'PASS_SELECTION_REQUIRED' });
  assert.throws(() => search(vault.pass, [member], null, 'fixture-tag-password'), { code: 'PASS_SELECTION_REQUIRED' });

  // HTTP and HTTPS are distinct; no assumed redirect or normalization.
  const http = reference({ ...value, url: 'http://example.net/fixture-context', note: null, tags: [] });
  assert.equal(previewReference(vault.pass, http).status, 'new');
  assert.equal(vault.pass.verify().generation, 0);
});

test('existing generation compare-and-swap still fences a stale advisory reference preview', t => {
  const vault = fixture(t);
  const preview = previewReference(vault.pass, reference());
  vault.pass.create(newRequest(0, 'intervening', memory()));
  assert.throws(() => vault.pass.create(newRequest(preview.expectedGeneration, 'stale-reference', reference())),
    { code: 'PASS_GENERATION_CONFLICT' });
  assert.equal(vault.pass.receipt({ operationId: 'stale-reference' }), null);
  assert.equal(previewReference(vault.pass, reference()).expectedGeneration, 1);
});

test('actual existing CLI and one-record MCP read the same explicit reference without a new command or network', t => {
  const dir = join(workspace(t), 'vault');
  function cli(cmd, input) {
    const res = spawnSync(process.execPath, [resolve('src/cli.mjs'), '--synthetic', '--vault', dir,
      '--owner', owner, cmd], { encoding: 'utf8', timeout: 10000,
      input: input === undefined ? undefined : JSON.stringify(input) });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    return JSON.parse(res.stdout);
  }
  cli('init', { members: [member, other] });
  const receipt = cli('create', newRequest(0, 'cli-reference', reference()));
  const id = receipt.changes[0].recordId;
  const record = cli('read', read(id));
  assert.equal(record.value.url, value.url);
  assert.deepEqual(cli('list', { members: [member], kind: 'reference', includeDeleted: false }), [record]);
  const before = cli('verify');
  const pass = openPass(syntheticPassOptions(dir, owner));
  assert.deepEqual(search(pass, [member], 'reading'), [record]);
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25',
      capabilities: {}, clientInfo: { name: 'fixture-reference-client', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_context', arguments: {} } }
  ].map(r => JSON.stringify(r) + '\n').join('');
  const mcp = spawnSync(process.execPath, [resolve('src/mcp/stdio.mjs'), '--synthetic', '--vault', dir,
    '--owner', owner, '--member', member, '--record', id],
  { encoding: 'utf8', input: requests, timeout: 10000 });
  assert.equal(mcp.status, 0, mcp.stderr);
  assert.equal(mcp.stderr, '');
  const result = mcp.stdout.trimEnd().split('\n').map(JSON.parse).find(r => r.id === 2);
  assert.deepEqual(result.result.structuredContent, record);
  assert.deepEqual(JSON.parse(result.result.content[0].text), record);
  assert.deepEqual(cli('verify'), before);
});

test('CLI search reuses scoped title/tag filters and never writes a generation or receipt', t => {
  const dir = join(workspace(t), 'vault');
  function cli(cmd, input) {
    return spawnSync(process.execPath, [resolve('src/cli.mjs'), '--synthetic', '--vault', dir,
      '--owner', owner, cmd], { encoding: 'utf8', timeout: 10000,
      input: input === undefined ? undefined : JSON.stringify(input) });
  }
  function ok(cmd, input) {
    const res = cli(cmd, input);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    return JSON.parse(res.stdout);
  }
  ok('init', { members: [member, other] });
  const shared = ok('create', newRequest(0, 'search-one', reference()));
  const distinct = ok('create', newRequest(1, 'search-two',
    reference({ ...value, title: 'fixture: garden notes', url: 'https://example.net/fixture-garden',
      tags: ['fixture-tag-reading'] })));
  const foreign = ok('create', newRequest(2, 'search-other', reference(value, other)));
  const removed = ok('create', newRequest(3, 'search-removed', reference({
    ...value, url: 'https://example.org/fixture-context'
  })));
  const removedChange = removed.changes[0];
  const tombstone = ok('delete', { operationId: 'search-tombstone', expectedGeneration: 4,
    recordId: removedChange.recordId, memberId: member, expectedSha256: removedChange.sha256 });
  const before = ok('verify');
  const names = readdirSync(dir).sort();
  const bytes = names.map(name => readFileSync(join(dir, name)));
  const pass = openPass(syntheticPassOptions(dir, owner));
  const recordId = shared.changes[0].recordId;
  const current = pass.read(read(recordId));

  for (const [selection, expected] of [
    [{ members: [member], titleContains: 'CONTEXTUAL', tag: null }, [recordId]],
    [{ members: [member], titleContains: null, tag: 'fixture-tag-agent' }, [recordId]],
    [{ members: [member], titleContains: 'context', tag: 'fixture-tag-reading' }, [recordId]],
    [{ members: [member], titleContains: 'garden', tag: 'fixture-tag-agent' }, []],
    [{ members: [other], titleContains: 'context', tag: null }, [foreign.changes[0].recordId]],
    [{ members: [member, other], titleContains: 'garden', tag: null }, [distinct.changes[0].recordId]]
  ]) {
    const found = ok('search-references', selection);
    assert.deepEqual(found, searchReferences(pass, selection));
    assert.deepEqual(found.map(r => r.recordId), expected);
    assert.equal(found.some(r => r.recordId === removedChange.recordId), false);
  }
  assert.deepEqual(ok('search-references',
    { members: [member], titleContains: 'context', tag: null }), [current]);

  for (const [input, code] of [
    [{ members: ['fixture-member-foreign'], titleContains: 'context', tag: null }, 'PASS_SCOPE_DENIED'],
    [{ members: [member], titleContains: null, tag: null }, 'PASS_SELECTION_REQUIRED'],
    [{ members: [member], titleContains: '', tag: null }, 'PASS_SELECTION_REQUIRED'],
    [{ members: [member], titleContains: null, tag: 'fixture-tag-password' }, 'PASS_SELECTION_REQUIRED'],
    [{ members: [member], titleContains: 'context' }, 'PASS_SELECTION_REQUIRED'],
    [{ members: [member], titleContains: 'context', tag: null, includeDeleted: true },
      'PASS_SELECTION_REQUIRED']
  ]) {
    const denied = cli('search-references', input);
    assert.equal(denied.status, 1);
    assert.equal(denied.stdout, '');
    assert.deepEqual(JSON.parse(denied.stderr), { schemaVersion: 'fundlix-pass-error@1', code });
  }
  assert.deepEqual(ok('verify'), before);
  assert.deepEqual(ok('receipt', { operationId: 'search-one' }), shared);
  assert.deepEqual(ok('receipt', { operationId: 'search-tombstone' }), tombstone);
  assert.equal(ok('receipt', { operationId: 'search-references' }), null);
  assert.deepEqual(readdirSync(dir).sort(), names);
  names.forEach((name, i) => assert.deepEqual(readFileSync(join(dir, name)), bytes[i]));
});
