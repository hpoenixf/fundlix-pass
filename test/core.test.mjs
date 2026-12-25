import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical, digest } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  fixture,
  owner,
  member,
  other,
  memory,
  ledger,
  policy,
  newRequest,
  select,
  read,
  memberList,
  importInto
} from './fixtures.mjs';

const rejects = (f, code) => assert.throws(f, (e) => e.code === code);

test('three typed records survive cold read with exact IDs, dates, minor units and provenance', (t) => {
  const f = fixture(t);
  const first = f.pass.create(newRequest(0, 'memory-one', memory()));
  const second = f.pass.create(newRequest(1, 'ledger-one', ledger));
  const third = f.pass.create(newRequest(2, 'policy-one', policy));
  const ids = [first, second, third].map((r) => r.changes[0].recordId);
  const cold = openPass(f.options);
  assert.deepEqual(cold.verify(), {
    status: 'verified',
    ownerId: owner,
    mode: 'synthetic',
    generation: 3,
    active: 3,
    deleted: 0,
    versions: 3,
    operations: 3
  });
  for (const [i, spec] of [memory(), ledger, policy].entries()) {
    const actual = cold.read(read(ids[i], spec.memberId));
    assert.equal(actual.recordId, ids[i]);
    assert.equal(actual.revision, 1);
    assert.equal(actual.previousSha256, null);
    assert.deepEqual(actual.provenance, spec.provenance);
    assert.deepEqual(actual.value, spec.value);
    assert.equal(actual.sha256, [first, second, third][i].changes[0].sha256);
  }
  assert.equal(cold.list(memberList()).length, 2);
  assert.equal(cold.list(memberList([other])).length, 1);
  assert.equal(cold.read(read(ids[1])).value.amountMinor, ledger.value.amountMinor);
  rejects(() => cold.read(read(ids[2])), 'PASS_NOT_FOUND');
  rejects(() => cold.list(memberList(['fixture-member-foreign'])), 'PASS_SCOPE_DENIED');
  rejects(() => openPass({ ...f.options, ownerId: 'fixture-owner-foreign' }), 'PASS_SCOPE_DENIED');
  rejects(() => initPass(f.options, { members: [member] }), 'PASS_VAULT_EXISTS');
});

test('durable receipt, same operation replay, stale generation and revision, tombstone and old record', (t) => {
  const f = fixture(t);
  const request = newRequest(0, 'create-one', memory());
  const receipt = f.pass.create(request);
  const id = receipt.changes[0].recordId,
    first = receipt.changes[0].sha256;
  assert.deepEqual(f.pass.create(request), receipt);
  assert.deepEqual(f.pass.receipt({ operationId: 'create-one' }), receipt);
  rejects(
    () => f.pass.create({ ...request, input: memory('fixture: prefers cloud tea') }),
    'PASS_OPERATION_CONFLICT'
  );
  rejects(() => f.pass.create(newRequest(0, 'stale', ledger)), 'PASS_GENERATION_CONFLICT');
  const update = {
    operationId: 'update-one',
    expectedGeneration: 1,
    recordId: id,
    expectedSha256: first,
    input: memory('fixture: prefers cloud tea')
  };
  const updated = f.pass.update(update);
  assert.equal(updated.changes[0].revision, 2);
  assert.equal(f.pass.read(read(id)).previousSha256, first);
  assert.deepEqual(f.pass.update(update), updated);
  rejects(
    () => f.pass.update({ ...update, expectedGeneration: 2, operationId: 'new-op' }),
    'PASS_RECORD_CONFLICT'
  );
  rejects(
    () =>
      f.pass.update({
        ...update,
        expectedGeneration: 2,
        operationId: 'change-kind',
        expectedSha256: updated.changes[0].sha256,
        input: ledger
      }),
    'PASS_RECORD_CONFLICT'
  );
  rejects(
    () =>
      f.pass.update({
        ...update,
        expectedGeneration: 2,
        operationId: 'change-member',
        expectedSha256: updated.changes[0].sha256,
        input: memory('fixture: cloud tea', other)
      }),
    'PASS_NOT_FOUND'
  );
  const deletion = {
    operationId: 'delete-one',
    expectedGeneration: 2,
    recordId: id,
    memberId: member,
    expectedSha256: updated.changes[0].sha256
  };
  const gone = f.pass.remove(deletion);
  assert.deepEqual(f.pass.remove(deletion), gone);
  assert.equal(f.pass.read(read(id)).value, null);
  assert.equal(f.pass.read(read(id)).status, 'deleted');
  assert.deepEqual(f.pass.list(memberList()), []);
  assert.equal(f.pass.list(memberList([member], true)).length, 1);
  assert.equal(f.pass.read(read(id, member, 1)).value.text, request.input.value.text);
  rejects(
    () =>
      f.pass.update({
        ...update,
        operationId: 'revive',
        expectedGeneration: 3,
        expectedSha256: gone.changes[0].sha256
      }),
    'PASS_RECORD_CONFLICT'
  );
  assert.equal(f.pass.verify().generation, 3);
  assert.equal(f.pass.receipt({ operationId: 'absent' }), null);
});

test('scoped export is deterministic and exact import preserves history and idempotently replays', (t) => {
  const src = fixture(t),
    dest = fixture(t);
  const first = src.pass.create(newRequest(0, 'create-one', memory()));
  const a = first.changes[0].recordId;
  const second = src.pass.create(newRequest(1, 'create-two', ledger));
  const third = src.pass.create(newRequest(2, 'create-three', policy));
  const ids = [a, second.changes[0].recordId, third.changes[0].recordId];
  src.pass.update({
    operationId: 'update-one',
    expectedGeneration: 3,
    recordId: a,
    expectedSha256: first.changes[0].sha256,
    input: memory('fixture: revised tea preference')
  });
  rejects(() => src.pass.exportRecords(select(ids, [member])), 'PASS_SCOPE_DENIED');
  rejects(() => src.pass.exportRecords(select([])), 'PASS_SELECTION_REQUIRED');
  const bundle = src.pass.exportRecords(select(ids));
  assert.equal(canonical(bundle), canonical(src.pass.exportRecords(select([...ids].reverse()))));
  assert.doesNotMatch(
    canonical(bundle),
    /keyId|keyProvider|operationId|requestSha256|ciphertext|secret/iu
  );
  const preview = dest.pass.previewImport(bundle);
  assert.equal(preview.eligible, true);
  assert.equal(preview.rows.length, 3);
  assert.equal(dest.pass.verify().generation, 0, 'preview does not write');
  const request = {
    operationId: 'import-one',
    expectedGeneration: preview.expectedGeneration,
    previewSha256: preview.sha256,
    bundle
  };
  const result = dest.pass.commitImport(request);
  assert.equal(result.changes.length, 4);
  assert.deepEqual(dest.pass.commitImport(request), result);
  assert.equal(dest.pass.verify().generation, 1);
  assert.equal(canonical(dest.pass.exportRecords(select(ids))), canonical(bundle));
  const duplicate = importInto(dest.pass, bundle, 'import-duplicate');
  assert.ok(duplicate.preview.rows.every((r) => r.status === 'already-current'));
  assert.equal(duplicate.receipt.result, 'no-change');
  assert.equal(duplicate.receipt.changes.length, 0);
  assert.equal(dest.pass.verify().versions, 4);
  const newer = src.pass.create(newRequest(4, 'create-four', memory('fixture: a different entry')));
  const narrowed = src.pass.exportRecords(select([newer.changes[0].recordId], [member]));
  assert.equal(narrowed.records.length, 1);
});

test('divergent revisions and a stale preview refuse the entire import until explicit review', (t) => {
  const src = fixture(t),
    dest = fixture(t);
  const r = src.pass.create(newRequest(0, 'seed', memory()));
  const id = r.changes[0].recordId;
  const old = src.pass.exportRecords(select([id], [member]));
  importInto(dest.pass, old, 'initial-copy');
  for (const [p, text] of [
    [src.pass, 'fixture: blue'],
    [dest.pass, 'fixture: green']
  ]) {
    p.update({
      operationId: 'branch',
      expectedGeneration: 1,
      recordId: id,
      expectedSha256: r.changes[0].sha256,
      input: memory(text)
    });
  }
  const unrelated = src.pass.create(newRequest(2, 'unrelated', ledger)).changes[0].recordId;
  const bundle = src.pass.exportRecords(select([unrelated, id], [member]));
  const preview = dest.pass.previewImport(bundle);
  assert.equal(preview.eligible, false);
  assert.ok(preview.rows.some((row) => row.status === 'conflict'));
  const before = dest.pass.verify();
  rejects(
    () =>
      dest.pass.commitImport({
        operationId: 'blocked',
        expectedGeneration: 2,
        previewSha256: preview.sha256,
        bundle
      }),
    'PASS_IMPORT_CONFLICT'
  );
  assert.deepEqual(dest.pass.verify(), before);
  rejects(() => dest.pass.read(read(unrelated)), 'PASS_NOT_FOUND');
  const independent = src.pass.exportRecords(select([unrelated], [member]));
  const p = dest.pass.previewImport(independent);
  dest.pass.create(newRequest(2, 'parallel-edit', policy));
  rejects(
    () =>
      dest.pass.commitImport({
        operationId: 'stale-preview',
        expectedGeneration: 2,
        previewSha256: p.sha256,
        bundle: independent
      }),
    'PASS_GENERATION_CONFLICT'
  );
  rejects(
    () =>
      dest.pass.commitImport({
        operationId: 'wrong-preview',
        expectedGeneration: 3,
        previewSha256: p.sha256,
        bundle: independent
      }),
    'PASS_PREVIEW_CHANGED'
  );
  const next = importInto(dest.pass, independent, 'fresh-review');
  assert.equal(next.receipt.result, 'committed');
  const older = dest.pass.previewImport(old);
  assert.equal(older.rows[0].status, 'older');
  assert.equal(dest.pass.read(read(id)).value.text, 'fixture: green');
});

test('corrupt/unsupported/foreign import and privileged or malformed inputs do not write', (t) => {
  const src = fixture(t),
    dest = fixture(t);
  const result = src.pass.create(newRequest(0, 'seed', memory()));
  const bundle = src.pass.exportRecords(select([result.changes[0].recordId], [member]));
  const before = dest.pass.verify();
  const rehash = (mutate) => {
    const copy = structuredClone(bundle);
    mutate(copy);
    const { sha256, ...body } = copy;
    return { ...body, sha256: digest(body) };
  };
  rejects(
    () => dest.pass.previewImport({ ...bundle, sha256: '0'.repeat(64) }),
    'PASS_IMPORT_INTEGRITY'
  );
  rejects(
    () => dest.pass.previewImport(rehash((b) => (b.schemaVersion = 'future@2'))),
    'PASS_SYNTHETIC_ONLY'
  );
  rejects(
    () => dest.pass.previewImport(rehash((b) => (b.ownerId = 'fixture-owner-foreign'))),
    'PASS_SCOPE_DENIED'
  );
  rejects(
    () => dest.pass.previewImport(rehash((b) => (b.records[0].value.text = 'fixture: changed'))),
    'PASS_RECORD_INTEGRITY'
  );
  rejects(
    () => dest.pass.previewImport(rehash((b) => b.records.push(b.records[0]))),
    'PASS_HISTORY_CONFLICT'
  );
  rejects(
    () => dest.pass.previewImport(rehash((b) => (b.records[0].kind = 'password'))),
    'PASS_UNSUPPORTED_RECORD_KIND'
  );
  for (const v of [
    { ...memory(), kind: 'credential' },
    { ...memory(), provenance: { ...memory().provenance, source: 'real-document' } },
    { ...memory(), value: { ...memory().value, text: 'fixture: password example' } },
    { ...memory(), value: { ...memory().value, secret: 'fixture-only' } },
    { ...memory(), value: { ...memory().value, text: 'ordinary personal text' } },
    { ...ledger, value: { ...ledger.value, amountMinor: 1.5 } },
    { ...ledger, value: { ...ledger.value, amountMinor: '0007' } },
    { ...ledger, value: { ...ledger.value, currency: 'XXX' } },
    { ...ledger, value: { ...ledger.value, occurredOn: '2026-02-30' } },
    { ...policy, value: { ...policy.value, coverageThrough: '2025-12-31' } }
  ])
    assert.throws(() => dest.pass.create(newRequest(0, 'invalid', v)), /^Error: PASS_/);
  rejects(
    () =>
      dest.pass.create(
        newRequest(0, 'foreign-member', memory('fixture: green', 'fixture-member-foreign'))
      ),
    'PASS_SCOPE_DENIED'
  );
  assert.deepEqual(dest.pass.verify(), before);
  const untouched = join(dest.root, 'real-mode');
  rejects(
    () => initPass({ ...dest.options, directory: untouched, mode: 'real' }, { members: [member] }),
    'PASS_SYNTHETIC_ONLY'
  );
  assert.equal(existsSync(untouched), false);
  const noKey = join(dest.root, 'no-key');
  rejects(
    () =>
      initPass(
        { ...dest.options, directory: noKey, keyProvider: () => null },
        { members: [member] }
      ),
    'PASS_KEY_UNAVAILABLE'
  );
  assert.equal(existsSync(noKey), false);
  const malformed = join(dest.root, 'malformed');
  rejects(
    () => initPass({ ...dest.options, directory: malformed }, { members: new Array(1) }),
    'PASS_SCOPE_DENIED'
  );
  assert.equal(existsSync(malformed), false);
});
