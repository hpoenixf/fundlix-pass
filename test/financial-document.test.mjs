import test from 'node:test';
import assert from 'node:assert/strict';
import { digest } from '../src/core/codec.mjs';
import {
  readFinancialDocumentState, previewFinancialDocument, prepareFinancialDocumentCreate
} from '../src/import/financial-document.mjs';
import { fixture, owner, member, other, memory, importInto, read } from './fixtures.mjs';

const scope = { mode: 'synthetic', ownerId: owner, members: [member, other] };
const clone = structuredClone;
function document(sourceType, lines) {
  const pages = lines.map((pageLines, i) => ({ page: i + 1, lines: pageLines }));
  return { schemaVersion: 'fundlix-pass-fixture-document@1', mode: 'synthetic',
    ownerId: owner, sourceType, asOf: '2026-01-31', pages, contentSha256: digest(pages) };
}
function extraction(doc, rows) {
  return { schemaVersion: 'fundlix-pass-financial-extraction@1', contentSha256: doc.contentSha256, rows };
}
function row(name, type, page, line, value, memberId = member, certainty = 'stated') {
  return { candidateId: 'fixture-candidate-' + name, memberId, type, page, line, certainty, value };
}
function statement() {
  const doc = document('investment-statement', [
    ['fixture: contribution CNY 100.00', 'fixture: interest CNY 2.50', 'fixture: fee CNY 1.25'],
    ['fixture: holding snapshot only', 'fixture: withdrawal amount unreadable']
  ]);
  const data = extraction(doc, [
    row('contribution', 'contribution', 1, 1, { currency: 'CNY', amountMinor: '10000', occurredOn: '2026-01-05' }),
    row('interest', 'interest', 1, 2, { currency: 'CNY', amountMinor: '250', occurredOn: '2026-01-20' }),
    row('fee', 'fee', 1, 3, { currency: 'CNY', amountMinor: '125', occurredOn: '2026-01-20' }),
    row('holding', 'holding-snapshot', 2, 1, null),
    row('withdrawal', 'withdrawal', 2, 2, null, member, 'uncertain')
  ]);
  return { doc, data };
}
function insurance() {
  const doc = document('insurance-policy', [
    ['fixture: medical coverage and premium in HKD', 'fixture: other page not selected']
  ]);
  return { doc, data: extraction(doc, [
    row('policy', 'policy', 1, 1, { policyType: 'medical', currency: 'HKD',
      coverageMinor: '2000000', premiumMinor: '60000', frequency: 'annual',
      coverageFrom: '2026-01-01', coverageThrough: null, renewalOn: null }, other)
  ]) };
}
function inspect(pass, doc, data, selectedScope = scope) {
  return previewFinancialDocument(selectedScope, doc, data, readFinancialDocumentState(pass, selectedScope));
}
function request(pass, doc, data, preview, name, operationId) {
  return { operationId, ...prepareFinancialDocumentCreate(scope, doc, data,
    readFinancialDocumentState(pass, scope), { previewSha256: preview.sha256, candidateId: 'fixture-candidate-' + name }) };
}

test('source-linked statement and policy: explicit selection, cold read, receipt and selected portable records', (t) => {
  const vault = fixture(t), receiver = fixture(t);
  const s = statement(), p = insurance();
  const preview = inspect(vault.pass, s.doc, s.data);
  assert.deepEqual(preview.rows.map((r) => r.status),
    ['review-required', 'review-required', 'review-required', 'unsupported-record', 'uncertain-source']);
  assert.deepEqual(preview.rows.slice(0, 3).map((r) => r.value.entryType), ['principal', 'interest', 'expense']);
  assert.equal(preview.rows[0].confidence, 'unverified');
  assert.equal(preview.rows[3].value, null);
  assert.equal(preview.rows[4].value, null);
  assert.equal(preview.rows[0].evidence.lineSha256, digest(s.doc.pages[0].lines[0]));
  assert.equal(vault.pass.verify().generation, 0);
  assert.throws(() => request(vault.pass, s.doc, s.data, preview, 'holding', 'holding-not-a-cashflow'),
    { code: 'PASS_DOCUMENT_REVIEW_REQUIRED' });

  const selected = request(vault.pass, s.doc, s.data, preview, 'contribution', 'confirm-contribution');
  const ledgerReceipt = vault.pass.create(selected);
  const ledgerId = ledgerReceipt.changes[0].recordId;
  assert.equal(ledgerReceipt.result, 'committed');
  assert.deepEqual(vault.pass.receipt({ operationId: 'confirm-contribution' }), ledgerReceipt);
  const ledger = vault.pass.read(read(ledgerId));
  assert.equal(ledger.value.amountMinor, '10000');
  assert.equal(ledger.value.period, '2026-01');
  assert.equal(ledger.provenance.evidenceSha256, preview.rows[0].evidence.anchorSha256);
  assert.equal(inspect(vault.pass, s.doc, s.data).rows[0].status, 'already-current');
  const incremental = inspect(vault.pass, s.doc, s.data);
  assert.equal(incremental.rows[1].status, 'review-required');
  const interestReceipt = vault.pass.create(request(vault.pass, s.doc, s.data, incremental,
    'interest', 'confirm-interest'));
  const interestId = interestReceipt.changes[0].recordId;
  assert.equal(vault.pass.read(read(interestId)).value.entryType, 'interest');
  assert.equal(inspect(vault.pass, s.doc, s.data).rows[1].status, 'already-current');

  const policyPreview = inspect(vault.pass, p.doc, p.data);
  const policyReceipt = vault.pass.create(request(vault.pass, p.doc, p.data, policyPreview, 'policy', 'confirm-policy'));
  const policyId = policyReceipt.changes[0].recordId;
  const policy = vault.pass.read(read(policyId, other));
  assert.equal(policy.value.documentSha256, p.doc.contentSha256);
  assert.equal(policy.value.coverageThrough, null);
  assert.equal(policy.value.renewalOn, null);
  assert.equal(policy.memberId, other);
  assert.deepEqual(vault.pass.create(selected), ledgerReceipt);
  assert.equal(vault.pass.verify().generation, 3);

  // A second vault imports the same selected ordinary records and original
  // revision chain. No raw pages, annotations, candidate labels or keys travel.
  const exported = vault.pass.exportRecords({ members: scope.members, recordIds: [ledgerId, policyId] });
  const portable = JSON.stringify(exported);
  for (const pageLine of [...s.doc.pages.flatMap((page) => page.lines), ...p.doc.pages[0].lines])
    assert.equal(portable.includes(pageLine), false);
  assert.equal(portable.includes('fixture-candidate-'), false);
  assert.equal(portable.includes(interestId), false);
  const imported = importInto(receiver.pass, exported, 'import-selected-financial');
  assert.equal(imported.receipt.result, 'committed');
  assert.deepEqual(receiver.pass.read(read(ledgerId)), ledger);
  assert.deepEqual(receiver.pass.read(read(policyId, other)), policy);
  const receiverPreview = inspect(receiver.pass, s.doc, s.data);
  assert.equal(receiverPreview.rows[0].status, 'already-current');
  assert.equal(receiverPreview.rows[1].status, 'review-required');
  assert.equal(inspect(receiver.pass, p.doc, p.data).rows[0].status, 'already-current');
});

test('repeat and conflicting extraction of the same anchor cannot create another record', (t) => {
  const vault = fixture(t), s = statement();
  const preview = inspect(vault.pass, s.doc, s.data);
  const receipt = vault.pass.create(request(vault.pass, s.doc, s.data, preview, 'contribution', 'first-source'));
  const id = receipt.changes[0].recordId;
  assert.throws(() => request(vault.pass, s.doc, s.data, inspect(vault.pass, s.doc, s.data),
    'contribution', 'duplicate-source'), { code: 'PASS_DOCUMENT_REVIEW_REQUIRED' });

  for (const change of [{ amountMinor: '10001' }, { currency: 'USD' }]) {
    const corrected = clone(s.data);
    Object.assign(corrected.rows[0].value, change);
    const changed = inspect(vault.pass, s.doc, corrected);
    assert.equal(changed.rows[0].status, 'source-conflict');
    assert.equal(changed.rows[0].comparisons[0].recordId, id);
    assert.throws(() => request(vault.pass, s.doc, corrected, changed, 'contribution', 'conflicting-source'),
      { code: 'PASS_DOCUMENT_REVIEW_REQUIRED' });
  }
  const reassigned = clone(s.data);
  reassigned.rows[0].memberId = other;
  assert.equal(inspect(vault.pass, s.doc, reassigned).rows[0].status, 'source-conflict');
  const duplicated = clone(s.data);
  duplicated.rows.push({ ...duplicated.rows[0], candidateId: 'fixture-candidate-repeated' });
  assert.throws(() => inspect(vault.pass, s.doc, duplicated), { code: 'PASS_DOCUMENT_DUPLICATE_ANCHOR' });

  // A new document with the same amount/date may overlap an old statement.
  const overlapping = document('investment-statement', [['fixture: overlapping statement contribution']]);
  const overlap = extraction(overlapping, [s.data.rows[0]]);
  assert.equal(inspect(vault.pass, overlapping, overlap).rows[0].status, 'comparison-required');
  const twins = document('investment-statement', [['fixture: matching amount one', 'fixture: matching amount two']]);
  const equalNewValue = { ...s.data.rows[0].value, amountMinor: '10001' };
  const two = extraction(twins, [
    row('one', 'contribution', 1, 1, equalNewValue),
    row('two', 'contribution', 1, 2, equalNewValue)
  ]);
  assert.deepEqual(inspect(vault.pass, twins, two).rows.map((r) => r.status),
    ['comparison-required', 'comparison-required']);
  assert.equal(vault.pass.verify().generation, 1);
});

test('an edited source remains anchored by its original version, and deletion does not resurrect it', (t) => {
  const vault = fixture(t), s = statement();
  const receipt = vault.pass.create(request(vault.pass, s.doc, s.data, inspect(vault.pass, s.doc, s.data),
    'contribution', 'create-original'));
  const id = receipt.changes[0].recordId;
  const original = vault.pass.read(read(id));
  vault.pass.update({ operationId: 'edit-record', expectedGeneration: 1, recordId: id,
    expectedSha256: original.sha256, input: { memberId: member, kind: 'ledger',
      value: { ...original.value, amountMinor: '11000' },
      provenance: { ...original.provenance, evidenceSha256: 'f'.repeat(64) } } });
  assert.equal(inspect(vault.pass, s.doc, s.data).rows[0].status, 'source-conflict');
  const current = vault.pass.read(read(id));
  vault.pass.remove({ operationId: 'delete-record', expectedGeneration: 2, recordId: id,
    memberId: member, expectedSha256: current.sha256 });
  assert.equal(inspect(vault.pass, s.doc, s.data).rows[0].status, 'deleted-source');
  assert.equal(vault.pass.verify().active, 0);
  assert.equal(vault.pass.verify().versions, 3);
});

test('scope, page digest, units, unsupported content and uncertain data fail closed', (t) => {
  const vault = fixture(t), s = statement();
  const wrongOwner = { ...scope, ownerId: 'fixture-owner-other' };
  assert.throws(() => readFinancialDocumentState(vault.pass, wrongOwner), { code: 'PASS_SCOPE_DENIED' });
  const limited = { ...scope, members: [member] };
  const p = insurance();
  assert.throws(() => inspect(vault.pass, p.doc, p.data, limited), { code: 'PASS_SCOPE_DENIED' });
  const wrongDoc = clone(s.doc);
  wrongDoc.ownerId = 'fixture-owner-other';
  assert.throws(() => inspect(vault.pass, wrongDoc, s.data), { code: 'PASS_SCOPE_DENIED' });
  const changedDoc = clone(s.doc);
  changedDoc.pages[0].lines[0] = 'fixture: differing source';
  assert.throws(() => inspect(vault.pass, changedDoc, s.data), { code: 'PASS_DOCUMENT_INTEGRITY' });
  assert.throws(() => inspect(vault.pass, s.doc, { ...s.data, contentSha256: 'a'.repeat(64) }),
    { code: 'PASS_DOCUMENT_INVALID' });
  const secretLine = document('investment-statement', [['fixture: password placeholder']]);
  assert.throws(() => inspect(vault.pass, secretLine, extraction(secretLine, [s.data.rows[0]])),
    { code: 'PASS_SYNTHETIC_ONLY' });
  assert.throws(() => inspect(vault.pass, { ...s.doc, mode: 'real' }, s.data), { code: 'PASS_SYNTHETIC_ONLY' });
  for (const invalid of [
    { ...s.data.rows[0], page: 3 },
    { ...s.data.rows[0], line: 4 },
    { ...s.data.rows[0], type: 'policy' },
    { ...s.data.rows[0], certainty: 'uncertain' }
  ]) {
    assert.throws(() => inspect(vault.pass, s.doc, extraction(s.doc, [invalid])), { code: 'PASS_DOCUMENT_INVALID' });
  }
  for (const invalid of [
    { amountMinor: 10000 }, { amountMinor: '100.00' }, { currency: 'EUR' }, { occurredOn: '2026-02-01' }
  ]) {
    const malformed = clone(s.data.rows[0]);
    Object.assign(malformed.value, invalid);
    assert.throws(() => inspect(vault.pass, s.doc, extraction(s.doc, [malformed])), { code: 'PASS_INVALID_RECORD' });
  }
  assert.equal(vault.pass.verify().generation, 0);
});

test('a stale preview or generation cannot silently confirm; original create receipt remains the only write result', (t) => {
  const vault = fixture(t), s = statement();
  const old = inspect(vault.pass, s.doc, s.data);
  const stale = request(vault.pass, s.doc, s.data, old, 'contribution', 'stale-financial');
  vault.pass.create({ operationId: 'intervening-memory', expectedGeneration: 0, input: memory() });
  assert.throws(() => request(vault.pass, s.doc, s.data, old, 'contribution', 'stale-financial'),
    { code: 'PASS_PREVIEW_CHANGED' });
  assert.throws(() => vault.pass.create(stale), { code: 'PASS_GENERATION_CONFLICT' });
  assert.equal(vault.pass.receipt({ operationId: 'stale-financial' }), null);
  const fresh = inspect(vault.pass, s.doc, s.data);
  const valid = request(vault.pass, s.doc, s.data, fresh, 'contribution', 'fresh-financial');
  const result = vault.pass.create(valid);
  assert.deepEqual(vault.pass.receipt({ operationId: 'fresh-financial' }), result);
  assert.equal(vault.pass.verify().generation, 2);
});

test('narrow financial review does not expose another member’s records; explicit household review detects reused source', (t) => {
  const vault = fixture(t), s = statement();
  const originalScope = {...scope, members:[member]};
  const originalPreview = inspect(vault.pass, s.doc, s.data, originalScope);
  const original = prepareFinancialDocumentCreate(originalScope, s.doc, s.data,
    readFinancialDocumentState(vault.pass, originalScope),
    {previewSha256: originalPreview.sha256, candidateId: 'fixture-candidate-contribution'});
  const receipt = vault.pass.create({operationId:'original-member-source',...original});
  const id = receipt.changes[0].recordId;

  const otherScope = {...scope, members:[other]};
  const reassigned = extraction(s.doc,[{...s.data.rows[0],memberId:other}]);
  const state = readFinancialDocumentState(vault.pass,otherScope);
  assert.deepEqual(state.records,[]);
  const narrow = previewFinancialDocument(otherScope,s.doc,reassigned,state);
  assert.deepEqual(narrow.rows[0].comparisons,[]);
  assert.equal(JSON.stringify(narrow).includes(id),false);

  // Only the explicitly owner-authorized household scope can show details of
  // the original source. No second write is permitted by that broader review.
  const household = inspect(vault.pass,s.doc,reassigned,scope);
  assert.equal(household.rows[0].status,'source-conflict');
  assert.equal(household.rows[0].comparisons[0].recordId,id);
  assert.throws(() => prepareFinancialDocumentCreate(scope,s.doc,reassigned,
    readFinancialDocumentState(vault.pass,scope),
    {previewSha256:household.sha256,candidateId:'fixture-candidate-contribution'}),
    {code:'PASS_DOCUMENT_REVIEW_REQUIRED'});
  assert.equal(vault.pass.verify().generation,1);
  assert.equal(vault.pass.verify().active,1);
});
