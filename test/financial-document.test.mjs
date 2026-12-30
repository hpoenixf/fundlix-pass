import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, sha256 } from '../src/core/codec.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { openPass } from '../src/service/pass.mjs';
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


// Each independent vault can confirm one selected statement line without
// knowing about the other's ID; a later explicit transport must not double count.
test('independent confirmed financial source IDs conflict on sync without partial writes', t => {
  const a=fixture(t), b=fixture(t), ap=a.pass, bp=b.pass, s=statement(), p=insurance();
  const snap=dir=>readdirSync(dir).sort().map(name=>[name,sha256(readFileSync(join(dir,name)))]);
  const stated=(pass, d, name, operation)=>pass.create(request(pass,d.doc,d.data,inspect(pass,d.doc,d.data),name,operation)).changes[0];
  const aLedger=stated(ap,s,'contribution','a-ledger'), bLedger=stated(bp,s,'contribution','b-ledger');
  const aPolicy=stated(ap,p,'policy','a-policy'), bPolicy=stated(bp,p,'policy','b-policy');
  const independent=stated(ap,s,'fee','a-fee');
  for(const [left,right,who] of [[aLedger,bLedger,member],[aPolicy,bPolicy,other]]) {
    assert.notEqual(left.recordId,right.recordId);
    assert.equal(ap.read(read(left.recordId,who)).provenance.evidenceSha256,
      bp.read(read(right.recordId,who)).provenance.evidenceSha256);
  }
  const bundle=ap.exportRecords({members:scope.members,recordIds:[aLedger.recordId,aPolicy.recordId,independent.recordId]});
  const refuses=operationId=>{
    const cold=openPass(b.options), previous=snap(b.options.directory), observed=cold.verify();
    const preview=cold.previewImport(bundle), statuses=Object.fromEntries(preview.rows.map(r=>[r.recordId,r.status]));
    assert.equal(preview.eligible,false,'same confirmed finance evidence cannot create another active ID');
    assert.equal(statuses[aLedger.recordId],'conflict');
    assert.equal(statuses[aPolicy.recordId],'conflict');
    assert.equal(statuses[independent.recordId],'new');
    assert.deepEqual(snap(b.options.directory),previous);
    assert.throws(()=>cold.commitImport({operationId,bundle,expectedGeneration:preview.expectedGeneration,previewSha256:preview.sha256}),{code:'PASS_IMPORT_CONFLICT'});
    assert.equal(cold.receipt({operationId}),null);
    assert.deepEqual(snap(b.options.directory),previous);
    assert.deepEqual(cold.verify(),observed);
  };
  refuses('duplicate-financial-active');
  const original=bp.read(read(bLedger.recordId));
  const corrected=bp.update({operationId:'b-correct',expectedGeneration:bp.verify().generation,
    recordId:original.recordId,expectedSha256:original.sha256,
    input:{kind:'ledger',memberId:member,value:{...original.value,amountMinor:'11000'},
      provenance:{...original.provenance,evidenceSha256:'f'.repeat(64)}}}).changes[0];
  refuses('duplicate-financial-history');
  bp.remove({operationId:'b-retire',expectedGeneration:bp.verify().generation,recordId:corrected.recordId,
    memberId:member,expectedSha256:corrected.sha256});
  refuses('duplicate-financial-deleted');
  // Review can explicitly select the nonconflicting line instead.
  const narrowed=ap.exportRecords({members:[member],recordIds:[independent.recordId]});
  const accepted=importInto(bp,narrowed,'finance-fee-only');
  assert.equal(accepted.receipt.changes[0].recordId,independent.recordId);
});


test('finance sync preserves distinct line/member/kind evidence and same-ID revision lifecycle',t=>{
  const a=fixture(t), b=fixture(t), ap=a.pass, bp=b.pass;
  const docs=document('investment-statement',[['fixture: first contribution','fixture: second contribution']]);
  const amount={currency:'CNY',amountMinor:'10000',occurredOn:'2026-01-05'};
  const first=extraction(docs,[row('one','contribution',1,1,amount)]);
  const second=extraction(docs,[row('two','contribution',1,2,amount)]);
  const createSelected=(pass,d,rows,id,operation)=>pass.create(request(pass,d,rows,inspect(pass,d,rows),id,operation)).changes[0];
  const aLine=createSelected(ap,docs,first,'one','first-line');
  const bLine=createSelected(bp,docs,second,'two','second-line');
  const aRecord=ap.read(read(aLine.recordId)), bRecord=bp.read(read(bLine.recordId));
  assert.deepEqual(aRecord.value,bRecord.value);
  assert.notEqual(aRecord.provenance.evidenceSha256,bRecord.provenance.evidenceSha256,'different lines on the same page have distinct evidence anchors');

  const polDoc=document('insurance-policy',[['fixture: first policy','fixture: second policy']]);
  const policyFields=insurance().data.rows[0].value;
  const p1=extraction(polDoc,[row('p1','policy',1,1,policyFields,other)]);
  const p2=extraction(polDoc,[row('p2','policy',1,2,policyFields,other)]);
  const aPolicy=createSelected(ap,polDoc,p1,'p1','policy-one'),bPolicy=createSelected(bp,polDoc,p2,'p2','policy-two');
  const polA=ap.read(read(aPolicy.recordId,other)),polB=bp.read(read(bPolicy.recordId,other));
  assert.equal(polA.value.documentSha256,polB.value.documentSha256);
  assert.notEqual(polA.provenance.evidenceSha256,polB.provenance.evidenceSha256);
  // The same synthetic supplied evidence hash does not make a different
  // member/kind a collision, and a missing hash is not inferred from value.
  const manual=(pass,operation,input)=>pass.create({operationId:operation,expectedGeneration:pass.verify().generation,input}).changes[0];
  const memberVariant=manual(ap,'other-member',{kind:'ledger',memberId:other,value:bRecord.value,provenance:bRecord.provenance});
  const kindVariant=manual(ap,'other-kind',{kind:'policy',memberId:member,value:polA.value,provenance:bRecord.provenance});
  manual(bp,'receiver-unbound',{kind:'ledger',memberId:member,value:bRecord.value,provenance:{...bRecord.provenance,evidenceSha256:null}});
  const noAnchor=manual(ap,'sender-unbound',{kind:'ledger',memberId:member,value:bRecord.value,provenance:{...bRecord.provenance,evidenceSha256:null}});
  const independentIds=[aLine.recordId,aPolicy.recordId,memberVariant.recordId,kindVariant.recordId,noAnchor.recordId];
  const portable=ap.exportRecords({members:scope.members,recordIds:independentIds});
  const accepted=importInto(bp,portable,'independent-finance');
  assert.equal(accepted.preview.eligible,true);
  assert.ok(accepted.preview.rows.every(r=>r.status==='new'));
  assert.equal(accepted.receipt.changes.length,independentIds.length);
  const updated=ap.update({operationId:'a-correct-value',expectedGeneration:ap.verify().generation,
    recordId:aLine.recordId,expectedSha256:aRecord.sha256,
    input:{kind:'ledger',memberId:member,provenance:aRecord.provenance,value:{...aRecord.value,amountMinor:'10100'}}}).changes[0];
  const latest=ap.exportRecords({members:[member],recordIds:[aLine.recordId]});
  const advanced=importInto(bp,latest,'ordinary-advance');
  assert.equal(advanced.preview.rows[0].status,'advance');
  assert.equal(advanced.receipt.changes[0].sha256,updated.sha256);
  assert.equal(bp.previewImport(latest).rows[0].status,'already-current');
  assert.equal(importInto(bp,latest,'ordinary-reimport').receipt.result,'no-change');
  const retired=ap.remove({operationId:'a-deleted',expectedGeneration:ap.verify().generation,
    recordId:updated.recordId,memberId:member,expectedSha256:updated.sha256}).changes[0];
  const deletion=ap.exportRecords({members:[member],recordIds:[aLine.recordId]});
  assert.equal(importInto(bp,deletion,'ordinary-delete').receipt.changes[0].sha256,retired.sha256);
  assert.equal(bp.previewImport(latest).rows[0].status,'older');
  assert.equal(importInto(bp,latest,'older-does-not-resurrect').receipt.result,'no-change');
  // An independently allocated active ID with an opaque manually supplied
  // digest still warrants review, even with a different interpretation.
  const revised=manual(ap,'opaque-review',{kind:'ledger',memberId:member,value:{...aRecord.value,amountMinor:'10500'},provenance:bRecord.provenance});
  const opaque=ap.exportRecords({members:[member],recordIds:[revised.recordId]});
  const plan=bp.previewImport(opaque);
  assert.equal(plan.rows[0].status,'conflict');
  assert.equal(plan.eligible,false);
  assert.throws(()=>bp.commitImport({operationId:'opaque-refused',bundle:opaque,expectedGeneration:plan.expectedGeneration,previewSha256:plan.sha256}),{code:'PASS_IMPORT_CONFLICT'});
  assert.equal(bp.receipt({operationId:'opaque-refused'}),null);
  // If that independently allocated record is already retired, its import
  // remains history only, not a newly active record or automatic correction.
  ap.remove({operationId:'opaque-retired',expectedGeneration:ap.verify().generation,
    recordId:revised.recordId,expectedSha256:revised.sha256,memberId:member});
  const historyOnly=ap.exportRecords({members:[member],recordIds:[revised.recordId]});
  assert.equal(importInto(bp,historyOnly,'history-only').receipt.result,'committed');
  assert.equal(bp.read(read(revised.recordId)).status,'deleted');
  // A user may explicitly correct the sender's evidence identity after review.
  // Preserve its existing record ID and revision history instead of fabricating
  // a delete/overwrite in the receiver or treating its digest as globally banned.
  const reconciled=manual(ap,'opaque-correctable',{kind:'ledger',memberId:member,
    value:{...bRecord.value,amountMinor:'10300'},provenance:bRecord.provenance});
  const beforeReview=ap.exportRecords({members:[member],recordIds:[reconciled.recordId]});
  assert.equal(bp.previewImport(beforeReview).rows[0].status,'conflict');
  const afterReview=ap.update({operationId:'reviewed-distinct-evidence',expectedGeneration:ap.verify().generation,
    recordId:reconciled.recordId,expectedSha256:reconciled.sha256,
    input:{kind:'ledger',memberId:member,value:{...bRecord.value,amountMinor:'10300'},
      provenance:{...bRecord.provenance,evidenceSha256:'2'.repeat(64)}}}).changes[0];
  const correctedBundle=ap.exportRecords({members:[member],recordIds:[reconciled.recordId]});
  const resolved=importInto(bp,correctedBundle,'reviewed-corrected-import');
  assert.equal(resolved.preview.eligible,true);
  assert.equal(bp.read(read(reconciled.recordId)).sha256,afterReview.sha256);
  assert.equal(bp.read(read(reconciled.recordId,member,1)).sha256,reconciled.sha256);
});


test('two competing financial source identities in a selected batch refuse atomic import',t=>{
  const a=fixture(t), receiver=fixture(t), s=statement();
  const one=a.pass.create(request(a.pass,s.doc,s.data,inspect(a.pass,s.doc,s.data),'contribution','batch-one')).changes[0];
  const prior=a.pass.read(read(one.recordId));
  // Represent an old independently allocated ID already present in a fixture vault.
  const two=a.pass.create({operationId:'batch-two',expectedGeneration:1,input:{
    kind:'ledger',memberId:member,provenance:prior.provenance,value:{...prior.value,amountMinor:'10001'}
  }}).changes[0];
  const bundle=a.pass.exportRecords({members:[member],recordIds:[one.recordId,two.recordId]});
  const pass=receiver.pass, counts=pass.verify(), plan=pass.previewImport(bundle);
  assert.equal(plan.eligible,false);
  assert.ok(plan.rows.every(row=>row.status==='conflict'));
  assert.throws(()=>pass.commitImport({operationId:'batch-refused',bundle,expectedGeneration:plan.expectedGeneration,previewSha256:plan.sha256}),{code:'PASS_IMPORT_CONFLICT'});
  assert.deepEqual(pass.verify(),counts);
  assert.equal(pass.receipt({operationId:'batch-refused'}),null);
});

test('finance sync fences changed evidence on same-ID advances but permits explicit corrections', t=>{
  for(const kind of ['ledger','policy']){
    const sender=fixture(t,kind+'-sender'), receiver=fixture(t,kind+'-receiver');
    const ap=sender.pass,bp=receiver.pass;
    const d=kind==='ledger'?statement():insurance(), who=kind==='ledger'?member:other;
    const base=d.data.rows[0], alternate={...base,candidateId:'fixture-candidate-alternate',line:2};
    const different=extraction(d.doc,[alternate]);
    const create=(pass,rows,id,operation)=>pass.create(request(pass,d.doc,rows,inspect(pass,d.doc,rows),id,operation)).changes[0];
    const a=create(ap,d.data,base.candidateId.slice('fixture-candidate-'.length),kind+'-a');
    const b=create(bp,different,'alternate',kind+'-b');
    const original=ap.read(read(a.recordId,who)), target=bp.read(read(b.recordId,who));
    assert.notEqual(original.provenance.evidenceSha256,target.provenance.evidenceSha256);
    const exportA=()=>ap.exportRecords({members:[who],recordIds:[a.recordId]});
    const update=(operation,prior,provenance,value=prior.value)=>ap.update({operationId:operation,
      expectedGeneration:ap.verify().generation,recordId:a.recordId,expectedSha256:prior.sha256,
      input:{kind,memberId:who,provenance,value}}).changes[0];
    importInto(bp,exportA(),kind+'-initial-import');

    const competing=update(kind+'-competing-anchor',original,target.provenance);
    const bundle=exportA(), counts=bp.verify();
    const plan=bp.previewImport(bundle);
    assert.equal(plan.eligible,false,'same-ID changed '+kind+' evidence is another ID conflict');
    assert.equal(plan.rows[0].status,'conflict');
    assert.throws(()=>bp.commitImport({operationId:kind+'-conflicting-advance',bundle,
      expectedGeneration:plan.expectedGeneration,previewSha256:plan.sha256}),{code:'PASS_IMPORT_CONFLICT'});
    assert.equal(bp.receipt({operationId:kind+'-conflicting-advance'}),null);
    assert.deepEqual(bp.verify(),counts);
    assert.deepEqual(bp.read(read(a.recordId,who)),original);
    assert.deepEqual(bp.read(read(b.recordId,who)),target);

    // A changed anchor also needs review when its other ID is now tombstoned.
    bp.remove({operationId:kind+'-remove-other',expectedGeneration:bp.verify().generation,
      recordId:b.recordId,memberId:who,expectedSha256:target.sha256});
    assert.equal(bp.previewImport(bundle).rows[0].status,'conflict');

    // Source correction may keep the rejected evidence revision in history:
    // only the new effective head needs a distinct anchor for this advance.
    const correction=update(kind+'-distinct-correction',ap.read(read(competing.recordId,who)),
      {...original.provenance,evidenceSha256:'3'.repeat(64)});
    const valid=exportA();
    assert.equal(importInto(bp,valid,kind+'-corrected-advance').preview.rows[0].status,'advance');
    assert.equal(bp.read(read(a.recordId,who)).sha256,correction.sha256);
    assert.equal(bp.read(read(a.recordId,who,2)).sha256,competing.sha256);
    assert.equal(bp.previewImport(bundle).rows[0].status,'older');
    assert.equal(bp.previewImport(valid).rows[0].status,'already-current');

    // Old vaults may already contain a coincident source identity. Permit
    // unchanged-anchor same-ID updates and repair them by a distinct anchor.
    const corrected=ap.read(read(a.recordId,who));
    const legacy=bp.create({operationId:kind+'-legacy-coincident-id',expectedGeneration:bp.verify().generation,
      input:{kind,memberId:who,value:corrected.value,provenance:corrected.provenance}}).changes[0];
    const revisedValue=kind==='ledger'?{...corrected.value,amountMinor:'10100'}:
      {...corrected.value,premiumMinor:'61000'};
    const ordinary=update(kind+'-unchanged-anchor',corrected,corrected.provenance,revisedValue);
    assert.equal(importInto(bp,exportA(),kind+'-ordinary-advance').preview.rows[0].status,'advance');
    const repaired=update(kind+'-repair-legacy-anchor',ap.read(read(ordinary.recordId,who)),
      {...corrected.provenance,evidenceSha256:'4'.repeat(64)},revisedValue);
    assert.equal(importInto(bp,exportA(),kind+'-repair-advance').preview.rows[0].status,'advance');
    assert.equal(bp.read(read(a.recordId,who)).sha256,repaired.sha256);
    assert.equal(bp.read(read(legacy.recordId,who)).sha256,legacy.sha256);
    assert.equal(bp.verify().active,2);
  }
});

test('cold CLI previews financial document and prepares only the exact reviewed create request', async (t) => {
  const root = fixture(t).root, dir = join(root, 'cli-financial');
  const { syntheticPassOptions } = await import('../src/synthetic.mjs');
  const call = (command, value) => spawnSync(process.execPath,
    [resolve('src/cli.mjs'), '--synthetic', '--vault', dir, '--owner', owner, command],
    { input: value === undefined ? undefined : JSON.stringify(value), encoding: 'utf8', timeout: 10000 });
  const ok = (command, value) => {
    const result = call(command, value);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  const reject = (command, value, code) => {
    const result = call(command, value);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.deepEqual(JSON.parse(result.stderr), { schemaVersion: 'fundlix-pass-error@1', code });
  };
  const bytes = () => readdirSync(dir).sort().map(name => [name, sha256(readFileSync(join(dir, name)))]);
  ok('init', { members: [member, other] });
  const pass = openPass(syntheticPassOptions(dir, owner));
  const s = statement(), p = insurance();
  const input = { members: [member, other], document: s.doc, extraction: s.data };
  const before = bytes(), state = ok('verify');
  const preview = ok('preview-financial-document', input);
  assert.deepEqual(preview, inspect(pass, s.doc, s.data));
  assert.equal(preview.status, 'preview-only');
  assert.deepEqual(preview.rows.map(r => r.status), ['review-required','review-required','review-required','unsupported-record','uncertain-source']);
  for (const line of s.doc.pages.flatMap(page => page.lines)) assert.equal(JSON.stringify(preview).includes(line), false);
  const approval = { previewSha256: preview.sha256, candidateId: 'fixture-candidate-contribution' };
  const preparation = { ...input, approval };
  const prepared = ok('prepare-financial-create', preparation);
  assert.deepEqual(prepared, prepareFinancialDocumentCreate(scope, s.doc, s.data, readFinancialDocumentState(pass, scope), approval));
  assert.equal('operationId' in prepared, false);
  const policyInput = { members: [other], document: p.doc, extraction: p.data };
  assert.deepEqual(ok('preview-financial-document', policyInput), inspect(pass, p.doc, p.data, {...scope,members:[other]}));
  reject('preview-financial-document', { ...policyInput, members: [member] }, 'PASS_SCOPE_DENIED');
  reject('preview-financial-document', { ...input, operationId: 'unasked-write' }, 'PASS_SELECTION_REQUIRED');
  reject('preview-financial-document', { ...input, rawPdf:'fixture: invented opaque bytes' }, 'PASS_SELECTION_REQUIRED');
  reject('preview-financial-document', { ...input, document:'fixture: not a page transcript' }, 'PASS_DOCUMENT_INVALID');
  reject('prepare-financial-create', input, 'PASS_SELECTION_REQUIRED');
  reject('prepare-financial-create', { ...preparation, approval: {...approval,candidateId:'fixture-candidate-holding'} }, 'PASS_DOCUMENT_REVIEW_REQUIRED');
  reject('prepare-financial-create', { ...preparation, approval: {...approval,candidateId:'fixture-candidate-withdrawal'} }, 'PASS_DOCUMENT_REVIEW_REQUIRED');
  reject('prepare-financial-create', { ...preparation, approval: {...approval,previewSha256:'0'.repeat(64)} }, 'PASS_PREVIEW_CHANGED');
  assert.deepEqual(bytes(), before);
  assert.deepEqual(ok('verify'), state);
  const intervening = ok('create', { operationId:'intervening-memory', expectedGeneration:0, input:memory() });
  const after = bytes();
  reject('prepare-financial-create', preparation, 'PASS_PREVIEW_CHANGED');
  assert.deepEqual(bytes(), after);
  assert.deepEqual(ok('receipt', { operationId:'intervening-memory' }), intervening);
  // Real write occurs only via a fresh reviewed preparation and explicit ordinary create.
  const latest = ok('preview-financial-document', input);
  const ready = ok('prepare-financial-create', {...input,approval:{...approval,previewSha256:latest.sha256}});
  const receipt = ok('create', {operationId:'explicit-confirm', ...ready});
  assert.deepEqual(ok('receipt',{operationId:'explicit-confirm'}),receipt);
  assert.equal(ok('preview-financial-document',input).rows[0].status,'already-current');
});
