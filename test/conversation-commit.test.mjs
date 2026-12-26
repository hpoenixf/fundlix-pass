import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { openPass } from '../src/service/pass.mjs';
import { prepareConversationExtraction, previewConversationExtraction } from '../src/import/conversation.mjs';
import { fixture, owner, member, other, memory, workspace, newRequest, read, select } from './fixtures.mjs';

const rejects = (fn, code) => assert.throws(fn, err => err.code === code);
const source = () => JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json', import.meta.url), 'utf8'));
const snapshot = dir => readdirSync(dir).sort().map(name => ({ name, sha256: sha256(readFileSync(join(dir, name))) }));
const preview = (pass, s) => previewConversationExtraction(
  { mode: 'synthetic', ownerId: owner, members: s.members },
  s.archive, s.selectedMessageIds, s.extraction,
  pass.list({ members: s.members, kind: 'memory', includeDeleted: false })
);
function request(pass, s, selectedCandidateIds, operationId) {
  const p = preview(pass, s);
  return { ...s, operationId, expectedGeneration: pass.verify().generation, previewSha256: p.sha256, selectedCandidateIds };
}
function proposals(s, list) {
  const packet = prepareConversationExtraction({ mode: 'synthetic', ownerId: owner, members: s.members }, s.archive, s.selectedMessageIds);
  return { ...s, extraction: { ...s.extraction, packetSha256: packet.sha256, proposals: list } };
}
const choice = 'fixture-candidate-tea';

test('confirmed subset participates in original atomic generation, receipt and deterministic repeat; source text stays unverified', t => {
  const f = fixture(t), s = source();
  const additional = { ...s.extraction.proposals[0], candidateId: 'fixture-candidate-garden', category: 'fact', text: 'fixture: imaginary garden' };
  const input = proposals(s, [s.extraction.proposals[0], additional]);
  const pass = f.pass, prior = preview(pass, input);
  assert.deepEqual(prior.rows.map(r => r.status), ['review-required', 'review-required']);
  const before = snapshot(f.options.directory);
  const selected = request(pass, input, [choice], 'confirm-tea');
  assert.deepEqual(snapshot(f.options.directory), before, 'preview and selection do not write');
  const receipt = pass.commitExtraction(selected);
  assert.equal(receipt.schemaVersion, 'fundlix-pass-receipt@1');
  assert.equal(receipt.result, 'committed');
  assert.equal(receipt.generation, 1);
  assert.equal(receipt.changes.length, 1);
  assert.equal(receipt.changes[0].kind, 'memory');
  const cold = openPass(f.options), id = receipt.changes[0].recordId;
  assert.deepEqual(cold.receipt({ operationId: 'confirm-tea' }), receipt);
  const actual = cold.read(read(id));
  assert.equal(actual.value.text, s.extraction.proposals[0].text);
  assert.equal(actual.value.confidence, 'unverified');
  assert.equal(actual.provenance.asOf, '2026-01-31', 'retain original offset-local date, not UTC or import time');
  assert.equal(actual.provenance.evidenceSha256, digest(prior.rows[0].evidence));
  assert.equal(actual.sha256, receipt.changes[0].sha256);
  assert.equal(cold.verify().active, 1);
  assert.equal(cold.verify().versions, 1);
  const bundle = cold.exportRecords(select([id], [member]));
  assert.doesNotMatch(canonical(bundle), /imaginary garden|unrelated imaginary board game|fixture-message-first|Yesterday I switched|packetSha256/u);
  rejects(() => cold.startupBriefing({ memberId: member, records: [{ recordId: id, expectedSha256: actual.sha256 }], format: 'json' }), 'PASS_BRIEFING_INELIGIBLE');
  const committed = snapshot(f.options.directory);
  assert.deepEqual(cold.commitExtraction(selected), receipt, 'same operation returns original verified receipt');
  assert.deepEqual(snapshot(f.options.directory), committed);
  rejects(() => cold.commitExtraction({ ...selected, selectedCandidateIds: [additional.candidateId] }), 'PASS_OPERATION_CONFLICT');
  rejects(() => cold.commitExtraction({ ...selected, operationId: 'new-stale', expectedGeneration: 1 }), 'PASS_PREVIEW_CHANGED');
  assert.deepEqual(snapshot(f.options.directory), committed);
  const again = request(cold, input, [choice], 'same-exact-text');
  assert.equal(preview(cold, input).rows[0].status, 'already-present-text');
  const noChange = cold.commitExtraction(again);
  assert.equal(noChange.result, 'no-change');
  assert.deepEqual(noChange.changes, []);
  assert.equal(cold.verify().versions, 1);
  assert.equal(cold.verify().active, 1);
  assert.equal(cold.verify().operations, 2);
  assert.deepEqual(openPass(f.options).receipt({ operationId: 'same-exact-text' }), noChange);
});

test('two selected eligible memories share one atomic generation and one original operation receipt', t => {
  const f = fixture(t), pass = f.pass, s = source();
  const second = { ...s.extraction.proposals[0], candidateId: 'fixture-candidate-fact', category: 'fact', text: 'fixture: garden observation' };
  const packet = proposals(s, [s.extraction.proposals[0], second]);
  const input = request(pass, packet, [choice, second.candidateId], 'two-confirmed');
  const receipt = pass.commitExtraction(input);
  assert.equal(receipt.generation, 1);
  assert.equal(receipt.changes.length, 2);
  const cold = openPass(f.options);
  assert.deepEqual(cold.receipt({ operationId: input.operationId }), receipt);
  assert.equal(cold.verify().active, 2);
  assert.equal(cold.verify().versions, 2);
  assert.equal(cold.verify().operations, 1);
  assert.deepEqual(receipt.changes.map(c => cold.read(read(c.recordId)).value.text).sort(),
    [s.extraction.proposals[0].text, second.text].sort());
});

test('selection and CAS reject stale generation, changed previews, possible conflicts and unauthorized input without mutation', t => {
  const f = fixture(t), pass = f.pass, s = source();
  const original = request(pass, s, [choice], 'hope-to-confirm');
  const initial = snapshot(f.options.directory);
  for (const ids of [[], [choice, choice], ['fixture-candidate-unknown'], Array(17).fill(choice)])
    rejects(() => pass.commitExtraction({ ...original, selectedCandidateIds: ids }), 'PASS_SELECTION_REQUIRED');
  rejects(() => pass.commitExtraction({ ...original, previewSha256: 'f'.repeat(64) }), 'PASS_PREVIEW_CHANGED');
  rejects(() => pass.commitExtraction({ ...original, ownerId: owner }), 'PASS_INVALID_OPERATION');
  rejects(() => pass.commitExtraction({ ...original, archive: { ...original.archive, ownerId: 'fixture-owner-foreign' } }), 'PASS_SCOPE_DENIED');
  rejects(() => pass.commitExtraction({ ...original, members: ['fixture-member-foreign'] }), 'PASS_SCOPE_DENIED');
  rejects(() => openPass({ ...f.options, ownerId: 'fixture-owner-foreign' }), 'PASS_SCOPE_DENIED');
  assert.deepEqual(snapshot(f.options.directory), initial);
  // An intervening ordinary write invalidates CAS, even if the old preview
  // cannot know whether its different wording is a semantic contradiction.
  pass.create(newRequest(0, 'existing', memory('fixture: prefers cloud tea')));
  const prior = snapshot(f.options.directory);
  rejects(() => pass.commitExtraction(original), 'PASS_GENERATION_CONFLICT');
  const conflicted = request(pass, s, [choice], 'conflicting-choice');
  assert.equal(preview(pass, s).rows[0].status, 'comparison-required');
  rejects(() => pass.commitExtraction(conflicted), 'PASS_EXTRACTION_CONFLICT');
  assert.deepEqual(snapshot(f.options.directory), prior);
  assert.equal(pass.verify().versions, 1);
  assert.equal(pass.receipt({ operationId: 'conflicting-choice' }), null);
});

test('mixed valid and ineligible or ambiguous candidates refuse the whole group; transcript roles never grant authority', t => {
  const f = fixture(t), pass = f.pass, s = source(), row = s.extraction.proposals[0];
  const bad = { ...row, category: 'fact', candidateId: 'fixture-candidate-assistant', evidenceMessageId: 'fixture-message-reply', text: 'fixture: assistant story' };
  const mixed = proposals(s, [row, bad]);
  const original = snapshot(f.options.directory);
  assert.deepEqual(preview(pass, mixed).rows.map(r => r.status), ['review-required', 'untrusted-source-role']);
  rejects(() => pass.commitExtraction(request(pass, mixed, [choice, bad.candidateId], 'mixed-rejected')), 'PASS_EXTRACTION_REVIEW_REQUIRED');
  for (const [overrides, status] of [
    [{ assertion: 'inferred' }, 'review-required'],
    [{ evidenceMessageId: null }, 'missing-evidence'],
    [{ timeReference: 'unknown' }, 'missing-time-basis'],
    [{ assertion: 'unknown', text: null }, 'unresolved-assertion']
  ]) {
    const unsafe = proposals(s, [{ ...row, ...overrides }]);
    assert.equal(preview(pass, unsafe).rows[0].status, status);
    rejects(() => pass.commitExtraction(request(pass, unsafe, [choice], 'bad-proposal')), 'PASS_EXTRACTION_REVIEW_REQUIRED');
  }
  const duplicate = proposals(s, [row, { ...row, candidateId: 'fixture-candidate-duplicate' }]);
  rejects(() => pass.commitExtraction(request(pass, duplicate, [choice], 'duplicate-proposal')), 'PASS_EXTRACTION_CONFLICT');
  const forOther = proposals(s, [{ ...row, memberId: other }]);
  rejects(() => pass.commitExtraction({ ...request(pass, s, [choice], 'wrong-member'), extraction: forOther.extraction }), 'PASS_SCOPE_DENIED');
  assert.deepEqual(snapshot(f.options.directory), original);
  assert.equal(pass.verify().generation, 0);
  assert.equal(pass.receipt({ operationId: 'mixed-rejected' }), null);
});

test('a new confirmation cannot silently resurrect a tombstone; old exact operation retains its original receipt', t => {
  const f = fixture(t), pass = f.pass, s = source();
  const once = request(pass, s, [choice], 'confirmed');
  const receipt = pass.commitExtraction(once), record = receipt.changes[0];
  pass.remove({ operationId: 'tombstone', expectedGeneration: 1, memberId: member, recordId: record.recordId, expectedSha256: record.sha256 });
  assert.equal(preview(pass, s).rows[0].status, 'review-required', 'active comparison no longer sees tombstone');
  const prior = snapshot(f.options.directory);
  rejects(() => pass.commitExtraction(request(pass, s, [choice], 'reimport-after-delete')), 'PASS_EXTRACTION_CONFLICT');
  assert.deepEqual(pass.commitExtraction(once), receipt, 'exact original operation is not re-executed');
  assert.deepEqual(snapshot(f.options.directory), prior);
  assert.equal(pass.verify().active, 0);
  assert.equal(pass.verify().deleted, 1);
  assert.equal(pass.verify().versions, 2);
});

test('actual separate-process CLI preview, explicit commit, receipt/readback and exact replay use same synthetic vault', t => {
  const dir = join(workspace(t), 'confirmed'), s = source();
  const call = (cmd, input) => spawnSync(process.execPath, [resolve('src/cli.mjs'), '--synthetic', '--vault', dir, '--owner', owner, cmd], {
    input: input === undefined ? undefined : JSON.stringify(input), encoding: 'utf8', timeout: 10000
  });
  const ok = (cmd, input) => {
    const result = call(cmd, input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  ok('init', { members: [member] });
  const before = snapshot(dir);
  const p = ok('preview-extraction', s);
  const generation = ok('verify').generation;
  assert.equal(generation, 0);
  assert.deepEqual(snapshot(dir), before);
  const r = { ...s, operationId: 'operator-chose-tea', expectedGeneration: generation, previewSha256: p.sha256, selectedCandidateIds: [choice] };
  const receipt = ok('commit-extraction', r);
  assert.equal(receipt.result, 'committed');
  assert.deepEqual(ok('receipt', { operationId: r.operationId }), receipt);
  const actual = ok('read', read(receipt.changes[0].recordId));
  assert.equal(actual.value.text, s.extraction.proposals[0].text);
  assert.equal(actual.value.confidence, 'unverified');
  assert.equal(actual.provenance.evidenceSha256, digest(p.rows[0].evidence));
  const after = snapshot(dir);
  assert.deepEqual(ok('commit-extraction', r), receipt);
  const denied = call('commit-extraction', { ...r, operationId: 'stale-new-operation' });
  assert.equal(denied.status, 1);
  assert.equal(denied.stdout, '');
  assert.equal(JSON.parse(denied.stderr).code, 'PASS_GENERATION_CONFLICT');
  assert.doesNotMatch(denied.stderr, /prefers dewdrop tea|fixture-message-first|confirmed/u);
  assert.deepEqual(snapshot(dir), after);
});
