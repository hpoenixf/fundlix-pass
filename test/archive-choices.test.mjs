import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cpSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { archiveOriginalFixture, readOriginalFixture } from '../src/import/financial-original-fixture.mjs';
import { previewOriginalFixtureLink, prepareConfirmedOriginalFixtureLink, retainOriginalFixtureLinkV2, readOriginalFixtureV2 } from '../src/import/financial-fixture-link.mjs';
import { retainConversationFixture, selectRetainedConversationFixture } from '../src/import/conversation-fixture-retention.mjs';
import { normalizeTaggedConversation, prepareConversationExtraction } from '../src/import/conversation.mjs';
import { member, other, owner, workspace } from './fixtures.mjs';

const snapshot=directory=>readdirSync(directory).sort().map(name=>[name,sha256(readFileSync(join(directory,name)))]);
const reject=(fn,code)=>assert.throws(fn,{code});
const scope={mode:'synthetic',ownerId:owner,members:[member,other]};

function fixtures(t){
  const root=workspace(t), binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-archive-choices'};
  const material=randomBytes(32),session=createProtectedFixtureSession(binding,createProtectedFixtureEnvelope(binding,material));
  t.after(()=>{session.lock();material.fill(0);});session.unlock(material);
  const common={...binding,keyProvider:session.keyProvider};
  const vault={...common,directory:join(root,'vault')};initPass(vault,{members:[member,other]});
  const pass=openPass(vault);
  function original(name,memberId,sourceType){
    const options={...common,memberId,directory:join(root,name)};
    const bytes=Buffer.from('%PDF-1.4\nfixture: raw '+name+' hidden marker\n%%EOF\n');
    const locator={schemaVersion:'fundlix-pass-original-fixture-locator@1',mode:'synthetic',ownerId:owner,
      memberId,sourceType,mediaType:'application/pdf',contentSha256:sha256(bytes),byteLength:bytes.length};
    const receipt=archiveOriginalFixture(options,{operation:'archive-original',locator},bytes);
    return {options,locator,receipt,bytes};
  }
  const policy=original('policy',member,'insurance-policy'), statement=original('statement',other,'investment-statement');
  const pages=[{page:1,lines:['fixture: contribution CNY 12.34']}];
  const document={schemaVersion:'fundlix-pass-fixture-document@1',mode:'synthetic',ownerId:owner,
    sourceType:'investment-statement',asOf:'2026-01-31',pages,contentSha256:digest(pages)};
  const candidateId='fixture-candidate-contribution';
  const extraction={schemaVersion:'fundlix-pass-financial-extraction@1',contentSha256:document.contentSha256,
    rows:[{candidateId,memberId:other,page:1,line:1,certainty:'stated',type:'contribution',
      value:{currency:'CNY',amountMinor:'1234',occurredOn:'2026-01-05'}}]};
  const args=[pass,statement.options,scope,document,extraction,statement.locator,candidateId];
  const draft=previewOriginalFixtureLink(...args);
  const {packet,request}=prepareConfirmedOriginalFixtureLink(...args,{reviewSha256:draft.reviewSha256});
  const fact=pass.create(request).changes[0];
  retainOriginalFixtureLinkV2(pass,statement.options,{operation:'retain-link-v2',locator:statement.locator,
    recordId:fact.recordId,expectedSha256:fact.sha256,packet});
  function conversation(name,members){
    const options={...common,members,directory:join(root,name)};
    const selectedScope={...scope,members};
    const archive=normalizeTaggedConversation(selectedScope,{sourceId:'fixture-source-'+name,
      archiveId:'fixture-archive-'+name,
      transcript:'### fixture-conversation-'+name+' fixture-message-'+name+'-one user 2026-01-01T00:00:00Z\nfixture: private '+name+' selected\n\n'+
      '### fixture-conversation-'+name+' fixture-message-'+name+'-two assistant null\nfixture: private '+name+' unselected'});
    const archiveSha256=digest(archive),ids=archive.messages.map(m=>m.messageId);
    const receipt=retainConversationFixture(options,{operation:'archive-conversation',archiveSha256,messageIds:ids},archive);
    return {options,archive,receipt,selectedScope,ids};
  }
  const first=conversation('first',[member]), second=conversation('second',[member,other]);
  const entries=[
    {kind:'original-v1',options:policy.options,receipt:policy.receipt,label:'fixture: policy example'},
    {kind:'original-v2',options:statement.options,receipt:statement.receipt,label:'fixture: statement example'},
    {kind:'conversation',options:first.options,receipt:first.receipt,label:'fixture: first conversation'},
    {kind:'conversation',options:second.options,receipt:second.receipt,label:null}
  ];
  const dirs=[vault.directory,...entries.map(entry=>entry.options.directory)];
  return{root,pass,fact,policy,statement,first,second,entries,dirs};
}

test('metadata chooser verifies two originals and two retained conversations; explicit next read only',async t=>{
  const f=fixtures(t), {listVerifiedArchiveChoices,verifySelectedArchiveChoice}=await import('../src/import/archive-choices.mjs');
  const before=f.dirs.map(snapshot), choices=listVerifiedArchiveChoices(scope,f.entries);
  assert.equal(choices.schemaVersion,'fundlix-pass-archive-choices@1');
  assert.equal(choices.mode,'synthetic');
  assert.deepEqual(choices.choices.map(row=>row.type),['insurance-policy','investment-statement','conversation','conversation']);
  assert.deepEqual(choices.choices.map(row=>row.receiptSha256),f.entries.map(e=>digest(e.receipt)));
  assert.deepEqual(choices.choices.map(row=>row.digestSummary),[
    f.policy.locator.contentSha256.slice(0,12),f.statement.locator.contentSha256.slice(0,12),
    f.first.receipt.archiveSha256.slice(0,12),f.second.receipt.archiveSha256.slice(0,12)]);
  assert.equal(choices.choices[0].byteLength,f.policy.bytes.length);
  assert.equal(choices.choices[2].messageCount,2);
  assert.deepEqual(listVerifiedArchiveChoices({...scope,members:[member]},[f.entries[0],f.entries[2]]).choices,[choices.choices[0],choices.choices[2]]);
  const output=canonical(choices);
  for(const entry of f.entries){
    assert.equal(output.includes(entry.options.directory),false);
    assert.equal(output.includes(entry.options.keyId),false);
  }
  for(const val of [f.policy.locator.contentSha256,f.statement.locator.contentSha256,
    f.first.receipt.archiveSha256,f.second.receipt.archiveSha256,'raw policy hidden marker',
    'raw statement hidden marker','private first selected','private second unselected',
    'fixture-source-first','fixture-archive-second',member,other])
    assert.equal(output.includes(val),false);
  assert.deepEqual(verifySelectedArchiveChoice(scope,f.entries[1],{receiptSha256:choices.choices[1].receiptSha256}),choices.choices[1]);
  assert.deepEqual(readOriginalFixtureV2(f.statement.options,{operation:'read-original-v2',locator:f.statement.locator}),f.statement.bytes);
  assert.deepEqual(verifySelectedArchiveChoice(scope,f.entries[0],{receiptSha256:choices.choices[0].receiptSha256}),choices.choices[0]);
  assert.deepEqual(readOriginalFixture(f.policy.options,{operation:'read-original',locator:f.policy.locator}),f.policy.bytes);
  assert.deepEqual(verifySelectedArchiveChoice(scope,f.entries[2],{receiptSha256:choices.choices[2].receiptSha256}),choices.choices[2]);
  const selected=selectRetainedConversationFixture(f.first.options,{operation:'select-extraction',
    archiveSha256:f.first.receipt.archiveSha256,messageIds:[f.first.ids[0]]});
  assert.deepEqual(selected,prepareConversationExtraction(f.first.selectedScope,f.first.archive,[f.first.ids[0]]));
  assert.equal(canonical(selected).includes('private first unselected'),false);
  assert.deepEqual(f.dirs.map(snapshot),before);

  const exported=f.pass.exportRecords({members:[other],recordIds:[f.fact.recordId]});
  assert.equal(canonical(exported).includes(f.statement.locator.contentSha256),false);
});

test('invalid or missing metadata, scope, key or storage refuses the complete view without mutation',async t=>{
  const f=fixtures(t), {listVerifiedArchiveChoices,verifySelectedArchiveChoice}=await import('../src/import/archive-choices.mjs');
  const before=f.dirs.map(snapshot), choices=listVerifiedArchiveChoices(scope,f.entries);
  let called=0;
  const watched={...f.entries[0],options:{...f.entries[0].options,keyProvider:r=>{called++;return f.entries[0].options.keyProvider(r);}}};
  // Validate every declared scope before starting any archive read.
  reject(()=>listVerifiedArchiveChoices({...scope,members:[member]},[watched,f.entries[1]]),'PASS_SCOPE_DENIED');
  reject(()=>listVerifiedArchiveChoices({...scope,members:[member]},[watched,f.entries[3]]),'PASS_SCOPE_DENIED');
  assert.equal(called,0);
  reject(()=>listVerifiedArchiveChoices(scope,[watched,{...f.entries[1],options:{...f.entries[1].options,ownerId:'fixture-owner-foreign'}}]),'PASS_SCOPE_DENIED');
  assert.equal(called,0);
  reject(()=>listVerifiedArchiveChoices(scope,[f.entries[0],f.entries[0]]),'PASS_SELECTION_REQUIRED');
  reject(()=>listVerifiedArchiveChoices(scope,[]),'PASS_SELECTION_REQUIRED');
  reject(()=>listVerifiedArchiveChoices(scope,Array.from({length:9},()=>f.entries[0])),'PASS_SELECTION_REQUIRED');
  reject(()=>listVerifiedArchiveChoices(scope,[{...f.entries[0],label:'not a fixture'}]),'PASS_SELECTION_REQUIRED');
  const falsified={...f.entries[2],receipt:{...f.entries[2].receipt,messageCount:3}};
  reject(()=>listVerifiedArchiveChoices(scope,[f.entries[0],falsified]),'PASS_ARCHIVE_RECEIPT_CONFLICT');
  reject(()=>verifySelectedArchiveChoice(scope,falsified,{receiptSha256:digest(falsified.receipt)}),'PASS_ARCHIVE_RECEIPT_CONFLICT');
  reject(()=>verifySelectedArchiveChoice(scope,f.entries[0],{receiptSha256:choices.choices[1].receiptSha256}),'PASS_SELECTION_REQUIRED');
  const wrongLocator={...f.entries[0],receipt:{...f.entries[0].receipt,locator:{...f.policy.locator,contentSha256:'0'.repeat(64)}}};
  reject(()=>listVerifiedArchiveChoices(scope,[wrongLocator]),'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  const missing=join(f.root,'missing');
  reject(()=>listVerifiedArchiveChoices(scope,[f.entries[0],{...f.entries[2],options:{...f.entries[2].options,directory:missing}}]),'PASS_STORAGE_UNAVAILABLE');
  reject(()=>verifySelectedArchiveChoice(scope,{...f.entries[2],options:{...f.entries[2].options,directory:missing}},
    {receiptSha256:choices.choices[2].receiptSha256}),'PASS_STORAGE_UNAVAILABLE');
  assert.equal(existsSync(missing),false);
  reject(()=>listVerifiedArchiveChoices(scope,[{...f.entries[1],kind:'original-v1'}]),'PASS_INTEGRITY');
  reject(()=>listVerifiedArchiveChoices(scope,[{...f.entries[0],options:{...f.entries[0].options,keyProvider:()=>null}}]),'PASS_KEY_UNAVAILABLE');
  const copied=join(f.root,'corrupt-copy');mkdirSync(copied,{mode:0o700});
  cpSync(f.first.options.directory,copied,{recursive:true});chmodSync(copied,0o700);
  const file=join(copied,'generation-000000.sealed');const payload=JSON.parse(readFileSync(file));
  const tag=Buffer.from(payload.tag,'base64');tag[0]^=1;payload.tag=tag.toString('base64');
  writeFileSync(file,canonical(payload)+'\n');const corruptBefore=snapshot(copied);
  reject(()=>listVerifiedArchiveChoices(scope,[f.entries[0],{...f.entries[2],options:{...f.entries[2].options,directory:copied}}]),'PASS_INTEGRITY');
  reject(()=>verifySelectedArchiveChoice(scope,{...f.entries[2],options:{...f.entries[2].options,directory:copied}},
    {receiptSha256:choices.choices[2].receiptSha256}),'PASS_INTEGRITY');
  assert.deepEqual(snapshot(copied),corruptBefore);
  assert.deepEqual(f.dirs.map(snapshot),before);
});
