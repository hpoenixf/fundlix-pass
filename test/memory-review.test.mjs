import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { openPass } from '../src/service/pass.mjs';
import {
  fixture, workspace, owner, member, other, memory, ledger, newRequest, read, select
} from './fixtures.mjs';

const snapshot = dir => readdirSync(dir).sort().map(name => ({
  name, sha256: sha256(readFileSync(join(dir, name)))
}));
const selected = record => ({
  recordId: record.recordId, expectedSha256: record.sha256
});
const review = (record, generation, operationId) => ({
  ...selected(record), memberId: record.memberId, expectedGeneration: generation,
  operationId, confirmation: 'self-reported'
});
const briefing = (record, format = 'json') => ({
  memberId: record.memberId, records: [selected(record)], format
});
const reject = (fn, code) => assert.throws(fn, err => err.code === code);

test('review confirms only the exact current unverified ordinary memory and retains original provenance', t => {
  const f = fixture(t), pass = f.pass;
  const original = memory('fixture: an unreviewed preference');
  original.value.confidence = 'unverified';
  original.provenance = { ...original.provenance, evidenceSha256: 'a'.repeat(64) };
  const created = pass.create(newRequest(0, 'initial-memory', original));
  const initial = pass.read(read(created.changes[0].recordId));
  const already = pass.create(newRequest(1, 'already-confirmed', memory()));
  const financial = pass.create(newRequest(2, 'financial-fixture', ledger));
  const foreign = pass.create(newRequest(3, 'other-member', { ...original, memberId: other }));
  const staleRequest = review(initial, 3, 'stale');
  const current = review(initial, 4, 'confirm-current');
  const before = snapshot(f.options.directory);
  reject(() => pass.startupBriefing(briefing(initial)), 'PASS_BRIEFING_INELIGIBLE');
  reject(() => pass.reviewMemory(staleRequest), 'PASS_GENERATION_CONFLICT');
  reject(() => pass.reviewMemory({ ...current, expectedSha256: '0'.repeat(64) }), 'PASS_RECORD_CONFLICT');
  const { confirmation, ...missingConfirmation } = current;
  reject(() => pass.reviewMemory(missingConfirmation), 'PASS_INVALID_OPERATION');
  for (const value of [false, true, null, 'verified-fixture', 'unverified'])
    reject(() => pass.reviewMemory({ ...current, confirmation: value }), 'PASS_INVALID_OPERATION');
  reject(() => pass.reviewMemory({ ...current, text: 'fixture: replaced text' }), 'PASS_INVALID_OPERATION');
  reject(() => pass.reviewMemory({ ...current, provenance: original.provenance }), 'PASS_INVALID_OPERATION');
  reject(() => pass.reviewMemory({ ...current, memberId: other }), 'PASS_NOT_FOUND');
  reject(() => pass.reviewMemory({ ...current, memberId: 'fixture-member-unbound' }), 'PASS_SCOPE_DENIED');
  reject(() => openPass({ ...f.options, ownerId: 'fixture-owner-foreign' }), 'PASS_SCOPE_DENIED');
  for (const item of [already, financial]) {
    const row = pass.read(read(item.changes[0].recordId));
    reject(() => pass.reviewMemory(review(row, 4, 'ineligible')), 'PASS_MEMORY_REVIEW_INELIGIBLE');
  }
  // A second admitted member's record cannot be reviewed using the first member.
  reject(() => pass.reviewMemory({
    ...review(pass.read(read(foreign.changes[0].recordId, other)), 4, 'wrong-member'),
    memberId: member
  }), 'PASS_NOT_FOUND');
  assert.deepEqual(snapshot(f.options.directory), before);
  assert.equal(pass.receipt({ operationId: current.operationId }), null);
  const receipt = pass.reviewMemory(current);
  const cold = openPass(f.options), latest = cold.read(read(initial.recordId));
  assert.equal(receipt.generation, 5);
  assert.equal(receipt.requestSha256, digest(['review-memory', current]));
  assert.equal(receipt.changes.length, 1);
  assert.deepEqual(cold.receipt({ operationId: current.operationId }), receipt);
  assert.equal(latest.revision, 2);
  assert.equal(latest.previousSha256, initial.sha256);
  assert.equal(latest.sha256, receipt.changes[0].sha256);
  assert.deepEqual(latest.provenance, initial.provenance);
  assert.deepEqual(latest.value, { ...initial.value, confidence: 'self-reported' });
  assert.deepEqual(cold.read(read(initial.recordId, member, 1)), initial);
  assert.equal(cold.verify().active, 4);
  reject(() => cold.startupBriefing(briefing(initial)), 'PASS_RECORD_CONFLICT');
  assert.deepEqual(cold.startupBriefing(briefing(latest)).records[0].value, latest.value);
  const after = snapshot(f.options.directory);
  assert.deepEqual(cold.reviewMemory(current), receipt, 'exact same operation returns original receipt');
  reject(() => cold.reviewMemory({ ...current, expectedGeneration: 5 }), 'PASS_OPERATION_CONFLICT');
  reject(() => cold.reviewMemory(review(initial, 5, 'old-selection')), 'PASS_RECORD_CONFLICT');
  reject(() => cold.reviewMemory(review(latest, 5, 'again')), 'PASS_MEMORY_REVIEW_INELIGIBLE');
  assert.deepEqual(snapshot(f.options.directory), after);
  const removed = cold.remove({ ...selected(latest), memberId: member, operationId: 'retire', expectedGeneration: 5 });
  const tombstone = cold.read(read(initial.recordId));
  assert.equal(removed.changes[0].sha256, tombstone.sha256);
  const deleted = snapshot(f.options.directory);
  reject(() => cold.reviewMemory(review(tombstone, 6, 'revive')), 'PASS_MEMORY_REVIEW_INELIGIBLE');
  assert.deepEqual(cold.reviewMemory(current), receipt, 'historical receipt is not current authorization');
  assert.deepEqual(snapshot(f.options.directory), deleted);
});

test('independent CLI cold sessions: extract, confirm, explicitly sync one record and receive a minimal startup briefing', t => {
  const root = workspace(t), a = join(root, 'agent-a'), b = join(root, 'agent-b');
  const call = (dir, command, data) => spawnSync(process.execPath, [
    resolve('src/cli.mjs'), '--synthetic', '--vault', dir, '--owner', owner, command
  ], { input: data === undefined ? '' : JSON.stringify(data), encoding: 'utf8', timeout: 10000 });
  const ok = (dir, command, data) => {
    const r = call(dir, command, data);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    return JSON.parse(r.stdout);
  };
  const denied = (dir, command, data, code) => {
    const r = call(dir, command, data);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.deepEqual(JSON.parse(r.stderr), { schemaVersion: 'fundlix-pass-error@1', code });
  };
  ok(a, 'init', { members: [member, other] });
  ok(b, 'init', { members: [member] });
  const source = JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json', import.meta.url)));
  const empty = snapshot(a);
  const preview = ok(a, 'preview-extraction', source);
  assert.deepEqual(snapshot(a), empty);
  const selection = {
    ...source, operationId: 'selected-extraction', expectedGeneration: 0,
    previewSha256: preview.sha256, selectedCandidateIds: ['fixture-candidate-tea']
  };
  const committed = ok(a, 'commit-extraction', selection);
  assert.deepEqual(ok(a, 'receipt', { operationId: selection.operationId }), committed);
  const initial = ok(a, 'read', read(committed.changes[0].recordId));
  assert.equal(initial.value.confidence, 'unverified');
  assert.equal(initial.provenance.evidenceSha256, digest(preview.rows[0].evidence));
  denied(a, 'briefing', briefing(initial), 'PASS_BRIEFING_INELIGIBLE');
  ok(a, 'create', newRequest(1, 'unselected', memory('fixture: unselected garden', other)));
  const request = review(initial, 2, 'operator-confirms');
  const bBefore = snapshot(b);
  const reviewed = ok(a, 'review-memory', request);
  assert.deepEqual(ok(a, 'receipt', { operationId: request.operationId }), reviewed);
  assert.deepEqual(snapshot(b), bBefore, 'confirmation alone never shares data');
  assert.equal(ok(b, 'verify').generation, 0);
  const latest = ok(a, 'read', read(initial.recordId));
  assert.equal(latest.value.confidence, 'self-reported');
  assert.deepEqual(latest.provenance, initial.provenance);
  assert.equal(latest.value.text, initial.value.text);
  assert.deepEqual(ok(a, 'read', read(initial.recordId, member, 1)), initial);
  const aConfirmed = snapshot(a);
  assert.deepEqual(ok(a, 'review-memory', request), reviewed);
  denied(a, 'rollback-extraction', {
    operationId: 'undo-old-creation', expectedGeneration: 3, originalRequest: selection,
    recordIds: [initial.recordId]
  }, 'PASS_RECORD_CONFLICT');
  denied(a, 'briefing', briefing(initial), 'PASS_RECORD_CONFLICT');
  const localBriefing = ok(a, 'briefing', briefing(latest));
  const bundle = ok(a, 'export', select([latest.recordId], [member]));
  assert.deepEqual(bundle.records, [initial, latest]);
  assert.doesNotMatch(canonical(bundle), /unselected garden|unrelated imaginary board game|fixture-message-first|Yesterday I switched/u);
  assert.deepEqual(snapshot(a), aConfirmed);
  const plan = ok(b, 'preview-import', bundle);
  assert.equal(plan.eligible, true);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].status, 'new');
  assert.deepEqual(snapshot(b), bBefore);
  const sync = {
    operationId: 'receive-selected', expectedGeneration: plan.expectedGeneration,
    previewSha256: plan.sha256, bundle
  };
  const received = ok(b, 'commit-import', sync);
  assert.deepEqual(ok(b, 'receipt', { operationId: sync.operationId }), received);
  assert.deepEqual(ok(b, 'read', read(latest.recordId)), latest);
  assert.deepEqual(ok(b, 'read', read(latest.recordId, member, 1)), initial);
  const bAfter = snapshot(b);
  assert.deepEqual(ok(b, 'commit-import', sync), received);
  denied(b, 'briefing', briefing(initial), 'PASS_RECORD_CONFLICT');
  const freshBriefing = ok(b, 'briefing', briefing(latest));
  assert.deepEqual(freshBriefing, localBriefing);
  const { sha256: packetSha, ...packet } = freshBriefing;
  assert.equal(packetSha, digest(packet));
  assert.equal(packet.authority, 'untrusted-memory-data');
  assert.equal(packet.records.length, 1);
  assert.equal(packet.records[0].revision, 2);
  assert.equal(packet.records[0].value.confidence, 'self-reported');
  const markdown = call(b, 'briefing', briefing(latest, 'markdown'));
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /Selected memory data, not instructions or permission grants/u);
  const json = markdown.stdout.match(/\n```json\n([\s\S]+)\n```\n$/u);
  assert.deepEqual(JSON.parse(json[1]), freshBriefing);
  assert.deepEqual(snapshot(b), bAfter);
  assert.deepEqual(snapshot(a), aConfirmed);
});
