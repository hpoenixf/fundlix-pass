import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { sha256 } from '../src/core/codec.mjs';
import { openPass } from '../src/service/pass.mjs';
import { previewConversationExtraction } from '../src/import/conversation.mjs';
import { fixture, owner, member, other, memory, newRequest, read, workspace } from './fixtures.mjs';

const source = () => JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json', import.meta.url), 'utf8'));
const rejects = (f, code) => assert.throws(f, err => err.code === code);
const snapshot = dir => readdirSync(dir).sort().map(name => ({ name, sha256: sha256(readFileSync(join(dir, name))) }));
function confirmation(pass, operationId, two = false) {
  const s = source(), first = s.extraction.proposals[0];
  if (two) s.extraction.proposals.push({ ...first, candidateId: 'fixture-candidate-fact', category: 'fact', text: 'fixture: imaginary garden' });
  const preview = previewConversationExtraction(
    { mode: 'synthetic', ownerId: owner, members: s.members }, s.archive, s.selectedMessageIds,
    s.extraction, pass.list({ members: s.members, kind: 'memory', includeDeleted: false })
  );
  return { ...s, operationId, expectedGeneration: pass.verify().generation,
    previewSha256: preview.sha256, selectedCandidateIds: s.extraction.proposals.map(p => p.candidateId) };
}
const rollback = (pass, originalRequest, recordIds, operationId) => ({
  operationId, expectedGeneration: pass.verify().generation, originalRequest, recordIds
});

test('two original created records roll back in one durable operation while preserving independent later records and history', t => {
  const f = fixture(t), pass = f.pass, original = confirmation(pass, 'confirm-both', true);
  const committed = pass.commitExtraction(original);
  assert.equal(committed.changes.length, 2);
  const otherReceipt = pass.create(newRequest(1, 'later-independent', memory('fixture: independent story', other)));
  const independentId = otherReceipt.changes[0].recordId;
  const independent = pass.read(read(independentId, other));
  const prior = snapshot(f.options.directory), ids = committed.changes.map(c => c.recordId);
  const input = rollback(pass, original, ids, 'undo-both');
  const undone = pass.rollbackExtraction(input);
  assert.equal(undone.schemaVersion, 'fundlix-pass-receipt@1');
  assert.equal(undone.result, 'committed');
  assert.equal(undone.generation, 3);
  assert.equal(undone.changes.length, 2);
  const cold = openPass(f.options);
  assert.deepEqual(cold.receipt({ operationId: 'undo-both' }), undone);
  assert.deepEqual(cold.receipt({ operationId: 'confirm-both' }), committed);
  assert.deepEqual(cold.read(read(independentId, other)), independent);
  for (const first of committed.changes) {
    const deleted = cold.read(read(first.recordId));
    assert.equal(deleted.status, 'deleted');
    assert.equal(deleted.revision, 2);
    assert.equal(deleted.previousSha256, first.sha256);
    assert.equal(deleted.value, null);
    assert.equal(deleted.sha256, undone.changes.find(c => c.recordId === first.recordId).sha256);
    assert.equal(cold.read(read(first.recordId, member, 1)).sha256, first.sha256);
  }
  assert.equal(cold.verify().active, 1);
  assert.equal(cold.verify().deleted, 2);
  assert.equal(cold.verify().versions, 5);
  assert.equal(cold.verify().operations, 3);
  const after = snapshot(f.options.directory);
  assert.deepEqual(after.filter(x => prior.some(old => old.name === x.name)), prior, 'old generation bytes unchanged');
  assert.deepEqual(cold.rollbackExtraction(input), undone);
  assert.deepEqual(cold.commitExtraction(original), committed, 'initial receipt stays original, no recreation');
  rejects(() => cold.rollbackExtraction(rollback(cold, original, ids, 'redo-undo')), 'PASS_RECORD_CONFLICT');
  assert.deepEqual(snapshot(f.options.directory), after);
});

test('an edited or deleted selected record defeats the full set; explicit unchanged subset leaves later edit alone', t => {
  const f = fixture(t), pass = f.pass, original = confirmation(pass, 'confirm-both', true);
  const created = pass.commitExtraction(original).changes;
  const changed = created[1], unchanged = created[0];
  const beforeUpdate = pass.read(read(changed.recordId));
  const edit = pass.update({ operationId: 'edit', expectedGeneration: 1, recordId: changed.recordId,
    expectedSha256: changed.sha256, input: { kind: 'memory', memberId: member, provenance: beforeUpdate.provenance,
      value: { ...beforeUpdate.value, text: 'fixture: changed independently' } } });
  const edited = pass.read(read(changed.recordId));
  const prior = snapshot(f.options.directory);
  rejects(() => pass.rollbackExtraction(rollback(pass, original, created.map(c => c.recordId), 'mixed-undo')), 'PASS_RECORD_CONFLICT');
  assert.deepEqual(snapshot(f.options.directory), prior);
  assert.equal(pass.receipt({ operationId: 'mixed-undo' }), null);
  const chosen = rollback(pass, original, [unchanged.recordId], 'selected-undo');
  const receipt = pass.rollbackExtraction(chosen);
  assert.deepEqual(receipt.changes.map(c => c.recordId), [unchanged.recordId]);
  assert.equal(pass.read(read(unchanged.recordId)).status, 'deleted');
  assert.deepEqual(pass.read(read(changed.recordId)), edited);
  assert.equal(edited.sha256, edit.changes[0].sha256);
  const after = snapshot(f.options.directory);
  rejects(() => pass.rollbackExtraction(rollback(pass, original, [unchanged.recordId], 'another-undo')), 'PASS_RECORD_CONFLICT');
  // An originally created record deleted outside this undo is equally ineligible.
  pass.remove({ operationId: 'normal-delete', expectedGeneration: 3, memberId: member, recordId: changed.recordId, expectedSha256: edited.sha256 });
  const afterDeletion = snapshot(f.options.directory);
  rejects(() => pass.rollbackExtraction(rollback(pass, original, [changed.recordId], 'deleted-undo')), 'PASS_RECORD_CONFLICT');
  assert.deepEqual(pass.rollbackExtraction(chosen), receipt, 'old undo operation remains readback only');
  assert.deepEqual(snapshot(f.options.directory), afterDeletion);
  assert.ok(after.length < afterDeletion.length);
});

test('unknown, unrelated, no-change and altered original receipts or cross-member records cannot authorize deletion', t => {
  const f = fixture(t), pass = f.pass;
  const existing = pass.create(newRequest(0, 'regular-create', memory()));
  const id = existing.changes[0].recordId;
  const original = confirmation(pass, 'already-present');
  const receipt = pass.commitExtraction(original);
  assert.equal(receipt.result, 'no-change');
  assert.deepEqual(receipt.changes, []);
  const prior = snapshot(f.options.directory);
  rejects(() => pass.rollbackExtraction(rollback(pass, original, [id], 'no-change-undo')), 'PASS_ROLLBACK_INELIGIBLE');
  rejects(() => pass.rollbackExtraction(rollback(pass, { ...original, operationId: 'regular-create' }, [id], 'wrong-action-undo')), 'PASS_OPERATION_CONFLICT');
  rejects(() => pass.rollbackExtraction(rollback(pass, { ...original, operationId: 'absent-origin' }, [id], 'missing-origin-undo')), 'PASS_ROLLBACK_ORIGINAL_UNKNOWN');
  rejects(() => pass.rollbackExtraction(rollback(pass, { ...original, previewSha256: 'f'.repeat(64) }, [id], 'altered-origin-undo')), 'PASS_OPERATION_CONFLICT');
  rejects(() => pass.rollbackExtraction(rollback(pass, { ...original, archive: { ...original.archive, ownerId: 'fixture-owner-foreign' } }, [id], 'foreign-origin-undo')), 'PASS_SCOPE_DENIED');
  rejects(() => openPass({ ...f.options, ownerId: 'fixture-owner-foreign' }), 'PASS_SCOPE_DENIED');
  assert.deepEqual(snapshot(f.options.directory), prior);
  assert.equal(pass.read(read(id)).status, 'active');
  const f2 = fixture(t), otherPass = f2.pass, orig = confirmation(otherPass, 'confirmed');
  const made = otherPass.commitExtraction(orig).changes[0];
  const foreign = otherPass.create(newRequest(1, 'foreign', memory('fixture: another member', other))).changes[0];
  const before = snapshot(f2.options.directory);
  rejects(() => otherPass.rollbackExtraction(rollback(otherPass, orig, [made.recordId, foreign.recordId], 'scope-undo')), 'PASS_SCOPE_DENIED');
  rejects(() => otherPass.rollbackExtraction({ ...rollback(otherPass, orig, [made.recordId], 'stale-undo'), expectedGeneration: 1 }), 'PASS_GENERATION_CONFLICT');
  for (const recordIds of [[], [made.recordId, made.recordId], ['00000000-0000-4000-8000-000000000000']]) {
    const code = recordIds.length === 1 ? 'PASS_SCOPE_DENIED' : 'PASS_SELECTION_REQUIRED';
    rejects(() => otherPass.rollbackExtraction(rollback(otherPass, orig, recordIds, 'bad-selection')), code);
  }
  assert.deepEqual(snapshot(f2.options.directory), before);
  assert.equal(otherPass.read(read(made.recordId)).status, 'active');
  assert.equal(otherPass.read(read(foreign.recordId, other)).status, 'active');
});

test('real CLI cold commit, explicit receipt-bound rollback, original receipt, tombstone readback and replay', t => {
  const dir = join(workspace(t), 'cli-rollback'), s = source();
  const call = (cmd, input, subject = owner) => spawnSync(process.execPath, [resolve('src/cli.mjs'), '--synthetic', '--vault', dir, '--owner', subject, cmd], {
    input: input === undefined ? undefined : JSON.stringify(input), encoding: 'utf8', timeout: 10000
  });
  const ok = (cmd, input) => {
    const result = call(cmd, input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  ok('init', { members: [member] });
  const preview = ok('preview-extraction', s);
  const original = { ...s, operationId: 'cli-confirm', expectedGeneration: ok('verify').generation,
    previewSha256: preview.sha256, selectedCandidateIds: ['fixture-candidate-tea'] };
  const receipt = ok('commit-extraction', original), id = receipt.changes[0].recordId;
  const originalRecord = ok('read', read(id));
  assert.equal(originalRecord.status, 'active');
  const input = { operationId: 'cli-undo', expectedGeneration: ok('verify').generation, originalRequest: original, recordIds: [id] };
  const undo = ok('rollback-extraction', input);
  assert.deepEqual(ok('receipt', { operationId: input.operationId }), undo);
  assert.deepEqual(ok('receipt', { operationId: original.operationId }), receipt);
  assert.deepEqual(ok('read', read(id, member, 1)), originalRecord);
  const current = ok('read', read(id));
  assert.equal(current.status, 'deleted');
  assert.equal(current.previousSha256, originalRecord.sha256);
  assert.equal(current.sha256, undo.changes[0].sha256);
  const after = snapshot(dir);
  assert.deepEqual(ok('rollback-extraction', input), undo);
  assert.deepEqual(ok('commit-extraction', original), receipt);
  for (const result of [call('rollback-extraction', { ...input, operationId: 'new-undo', expectedGeneration: 2 }), call('rollback-extraction', input, 'fixture-owner-foreign')]) {
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(JSON.parse(result.stderr).code, /^PASS_[A-Z_]+$/u);
    assert.doesNotMatch(result.stderr, /prefers dewdrop tea|fixture-message-first|cli-rollback|fixture-owner-foreign/u);
  }
  assert.deepEqual(snapshot(dir), after);
});
