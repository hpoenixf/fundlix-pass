import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/core/codec.mjs';
import { openPass } from '../src/service/pass.mjs';
import { previewConversationExtraction } from '../src/import/conversation.mjs';
import { fixture, owner, member, other, memory, newRequest, read, select } from './fixtures.mjs';

const source = () => JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json', import.meta.url)));
const snapshot = dir => readdirSync(dir).sort().map(name => ({
  name, sha256: sha256(readFileSync(join(dir, name)))
}));
const rejects = (f, code) => assert.throws(f, e => e.code === code);
const sync = (bundle, preview, operationId) => ({
  bundle, expectedGeneration: preview.expectedGeneration, previewSha256: preview.sha256, operationId
});
function extract(pass, operationId) {
  const s = source();
  const preview = previewConversationExtraction(
    { mode: 'synthetic', ownerId: owner, members: s.members }, s.archive, s.selectedMessageIds, s.extraction,
    pass.list({ members: s.members, kind: 'memory', includeDeleted: false })
  );
  const receipt = pass.commitExtraction({
    ...s, operationId, expectedGeneration: pass.verify().generation,
    previewSha256: preview.sha256, selectedCandidateIds: ['fixture-candidate-tea']
  });
  return pass.read(read(receipt.changes[0].recordId));
}
function confirm(pass, record, operationId) {
  const receipt = pass.reviewMemory({
    operationId, expectedGeneration: pass.verify().generation, recordId: record.recordId,
    memberId: record.memberId, expectedSha256: record.sha256, confirmation: 'self-reported'
  });
  return pass.read(read(receipt.changes[0].recordId, record.memberId));
}
const withEvidence = (record, overrides = {}) => ({
  kind: 'memory', memberId: record.memberId, provenance: record.provenance,
  value: record.value, ...overrides
});

test('two independent extraction IDs collide during explicit sync; corrections and tombstones do not allow silent resurrection', t => {
  const a = fixture(t), b = fixture(t), ap = a.pass, bp = b.pass;
  const ar = extract(ap, 'agent-a-extraction'), br = extract(bp, 'agent-b-extraction');
  assert.notEqual(ar.recordId, br.recordId);
  assert.equal(ar.provenance.evidenceSha256, br.provenance.evidenceSha256);
  assert.equal(ar.value.text, br.value.text);
  const reviewed = confirm(ap, ar, 'agent-a-confirms');
  // Confidence differences do not create a new source identity.
  assert.equal(reviewed.value.confidence, 'self-reported');
  assert.equal(br.value.confidence, 'unverified');
  const otherReceipt = ap.create(newRequest(2, 'independent-record', memory('fixture: unrelated garden', other)));
  const independentId = otherReceipt.changes[0].recordId;
  const bundle = ap.exportRecords(select([ar.recordId, independentId]));
  function assertRefusesUnchanged(operationId) {
    const cold = openPass(b.options), before = snapshot(b.options.directory), counters = cold.verify();
    const plan = cold.previewImport(bundle);
    assert.equal(plan.eligible, false);
    const row = plan.rows.find(r => r.recordId === ar.recordId);
    assert.deepEqual(row, {
      recordId: ar.recordId, status: 'conflict', localRevision: 0, incomingRevision: 2
    });
    assert.equal(plan.rows.find(r => r.recordId === independentId).status, 'new');
    assert.deepEqual(snapshot(b.options.directory), before);
    rejects(() => cold.commitImport(sync(bundle, plan, operationId)), 'PASS_IMPORT_CONFLICT');
    assert.equal(cold.receipt({ operationId }), null);
    assert.deepEqual(snapshot(b.options.directory), before);
    assert.deepEqual(cold.verify(), counters);
    rejects(() => cold.read(read(independentId, other)), 'PASS_NOT_FOUND');
  }
  assertRefusesUnchanged('duplicate-active');
  // A different current text does not make the original source revision unused.
  const corrected = bp.update({
    operationId: 'correct-original', expectedGeneration: 1, recordId: br.recordId,
    expectedSha256: br.sha256,
    input: withEvidence(br, { value: { ...br.value, text: 'fixture: changed tea preference' } })
  });
  assert.equal(bp.read(read(br.recordId)).revision, 2);
  assertRefusesUnchanged('duplicate-corrected-history');
  const deleted = bp.remove({
    operationId: 'retire-original', expectedGeneration: 2, recordId: br.recordId,
    memberId: member, expectedSha256: corrected.changes[0].sha256
  });
  assert.equal(bp.read(read(br.recordId)).sha256, deleted.changes[0].sha256);
  assert.equal(bp.verify().active, 0);
  assertRefusesUnchanged('duplicate-tombstone-history');
  assert.deepEqual(bp.read(read(br.recordId, member, 1)), br);
  // The operator can select an actually independent record without altering
  // identities/evidence or deleting anything to force a conflicting bundle.
  const narrowed = ap.exportRecords(select([independentId], [other]));
  const plan = bp.previewImport(narrowed);
  assert.equal(plan.eligible, true);
  const accepted = bp.commitImport(sync(narrowed, plan, 'selected-independent'));
  assert.equal(accepted.changes.length, 1);
  assert.equal(bp.read(read(independentId, other)).sha256, otherReceipt.changes[0].sha256);
  assert.equal(bp.verify().deleted, 1);
});

test('two new exact evidence identities in one bundle conflict; a tombstone-only bundle is not a new active ID', t => {
  const a = fixture(t), b = fixture(t), ap = a.pass, bp = b.pass;
  const item = memory('fixture: identical source claim');
  item.provenance = { ...item.provenance, evidenceSha256: 'a'.repeat(64) };
  // Model a pre-existing vault with two independently allocated IDs of the
  // same source: ordinary explicit record creation remains unchanged.
  const first = ap.create(newRequest(0, 'first', item)).changes[0];
  const second = ap.create(newRequest(1, 'second', item)).changes[0];
  assert.notEqual(first.recordId, second.recordId);
  const both = ap.exportRecords(select([first.recordId, second.recordId], [member]));
  const before = snapshot(b.options.directory);
  const conflict = bp.previewImport(both);
  assert.equal(conflict.eligible, false);
  assert.ok(conflict.rows.every(row => row.status === 'conflict'));
  rejects(() => bp.commitImport(sync(both, conflict, 'mixed')), 'PASS_IMPORT_CONFLICT');
  assert.equal(bp.receipt({ operationId: 'mixed' }), null);
  assert.deepEqual(snapshot(b.options.directory), before);
  ap.remove({
    operationId: 'retire-first', expectedGeneration: 2, recordId: first.recordId,
    memberId: member, expectedSha256: first.sha256
  });
  const mixed = ap.exportRecords(select([first.recordId, second.recordId], [member]));
  const mixedPlan = bp.previewImport(mixed);
  assert.equal(mixedPlan.eligible, false, 'same batch tombstone history cannot admit a duplicate active identity');
  assert.equal(mixedPlan.rows.find(r => r.recordId === first.recordId).status, 'new');
  assert.equal(mixedPlan.rows.find(r => r.recordId === second.recordId).status, 'conflict');
  rejects(() => bp.commitImport(sync(mixed, mixedPlan, 'resurrect')), 'PASS_IMPORT_CONFLICT');
  assert.deepEqual(snapshot(b.options.directory), before);
  const onlyOld = ap.exportRecords(select([first.recordId], [member]));
  const oldPlan = bp.previewImport(onlyOld);
  assert.equal(oldPlan.eligible, true);
  bp.commitImport(sync(onlyOld, oldPlan, 'historical-only'));
  assert.equal(bp.verify().active, 0);
  assert.equal(bp.verify().deleted, 1);
  const onlySecond = ap.exportRecords(select([second.recordId], [member]));
  const oldConflict = bp.previewImport(onlySecond);
  assert.equal(oldConflict.eligible, false);
  assert.equal(oldConflict.rows[0].status, 'conflict');
});

test('same-ID replay/advance/older and distinct evidence or scopes retain ordinary sync semantics', t => {
  const a = fixture(t), b = fixture(t), ap = a.pass, bp = b.pass;
  const initial = extract(ap, 'extract-once');
  const original = ap.exportRecords(select([initial.recordId], [member]));
  const plan = bp.previewImport(original);
  assert.equal(plan.eligible, true);
  assert.equal(plan.rows[0].status, 'new');
  const operation = sync(original, plan, 'initial-sync');
  const receipt = bp.commitImport(operation);
  assert.deepEqual(bp.commitImport(operation), receipt);
  assert.equal(bp.previewImport(original).rows[0].status, 'already-current');
  const newer = confirm(ap, initial, 'self-report');
  const advanced = ap.exportRecords(select([initial.recordId], [member]));
  const next = bp.previewImport(advanced);
  assert.equal(next.eligible, true);
  assert.equal(next.rows[0].status, 'advance');
  const adv = bp.commitImport(sync(advanced, next, 'advance-current'));
  assert.equal(adv.changes.length, 1);
  assert.deepEqual(bp.read(read(initial.recordId)), newer);
  assert.equal(bp.previewImport(original).rows[0].status, 'older');
  const old = bp.previewImport(original);
  assert.equal(bp.commitImport(sync(original, old, 'older-no-change')).result, 'no-change');
  // An exact phrase alone isn't provenance or identity. Keep distinct source
  // evidence, member, category, and explicitly unbound ordinary memories.
  const variants = [
    withEvidence(initial, { provenance: { ...initial.provenance, evidenceSha256: 'b'.repeat(64) } }),
    withEvidence(initial, { memberId: other }),
    withEvidence(initial, { value: { ...initial.value, category: 'fact' } }),
    withEvidence(initial, { provenance: { ...initial.provenance, evidenceSha256: null } }),
    withEvidence(initial, { provenance: { ...initial.provenance, evidenceSha256: null } }),
    withEvidence(initial, { value: { ...initial.value, text: 'fixture: independent claim from same evidence' } })
  ];
  const independent = variants.map((item, i) => ap.create(newRequest(2 + i, 'independent-' + i, item)).changes[0].recordId);
  const bundle = ap.exportRecords(select(independent));
  const distinct = bp.previewImport(bundle);
  assert.equal(distinct.eligible, true);
  assert.ok(distinct.rows.every(row => row.status === 'new'));
  const accepted = bp.commitImport(sync(bundle, distinct, 'different-source-or-scope'));
  assert.equal(accepted.changes.length, independent.length);
  const cold = openPass(b.options);
  assert.deepEqual(cold.receipt({ operationId: 'different-source-or-scope' }), accepted);
  assert.equal(cold.verify().active, 1 + independent.length);
  assert.deepEqual(cold.read(read(initial.recordId)), newer);
});
