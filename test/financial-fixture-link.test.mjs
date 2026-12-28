import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { cpSync, chmodSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { archiveOriginalFixture, recoverOriginalFixtureReceipt } from '../src/import/financial-original-fixture.mjs';
import { seal, unseal } from '../src/security/sealed.mjs';
import * as v2 from '../src/import/financial-fixture-link.mjs';
import { previewOriginalFixtureLink, prepareConfirmedOriginalFixtureLink, verifyOriginalFixtureLink } from '../src/import/financial-fixture-link.mjs';
import { owner, member, other, read, workspace } from './fixtures.mjs';

function tinyFixturePdf(line) {
  const chunks=[Buffer.from('%PDF-1.4\n%', 'ascii'),Buffer.from([0xe2,0xe3,0xcf,0xd3,0x0a])];
  const at=()=>chunks.reduce((n,b)=>n+b.length,0);
  const offsets=[];
  const object=(n,body)=>{
    offsets[n]=at();
    chunks.push(Buffer.from(n+' 0 obj\n'+body+'\nendobj\n','ascii'));
  };
  const stream='BT /F1 12 Tf 30 100 Td ('+line+') Tj ET\n';
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>');
  object(4,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  object(5,'<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream');
  const xref=at();
  chunks.push(Buffer.from('xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n','ascii'));
  return Buffer.concat(chunks);
}


const snapshot=dir=>readdirSync(dir).sort().map(name=>({name,sha256:sha256(readFileSync(join(dir,name)))}));
const reject=(fn,code)=>assert.throws(fn,{code});
const selected=packet=>({operation:'verify-link',packet});

function setup(t){
  const root=workspace(t);
  const binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-linked-proof'};
  const material=randomBytes(32), envelope=createProtectedFixtureEnvelope(binding,material);
  const session=createProtectedFixtureSession(binding,envelope);
  t.after(()=>{session.lock();material.fill(0);});
  session.unlock(material);
  let failAt=0,calls=0;
  const vault={...binding,directory:join(root,'facts'),
    keyProvider:request=>failAt!==0 && ++calls===failAt?null:session.keyProvider(request)};
  const archive={...binding,memberId:member,directory:join(root,'original'),keyProvider:session.keyProvider};
  initPass(vault,{members:[member,other]});
  const pass=openPass(vault);
  const scope={mode:'synthetic',ownerId:owner,members:[member,other]};
  const original=tinyFixturePdf('fixture: independent original marker');
  const pages=[{page:1,lines:['fixture: contribution CNY 12.34 supplied by reviewer']}];
  const document={schemaVersion:'fundlix-pass-fixture-document@1',mode:'synthetic',ownerId:owner,
    sourceType:'investment-statement',asOf:'2026-01-31',pages,contentSha256:digest(pages)};
  const candidateId='fixture-candidate-contribution';
  const extraction={schemaVersion:'fundlix-pass-financial-extraction@1',contentSha256:document.contentSha256,
    rows:[{candidateId,memberId:member,page:1,line:1,certainty:'stated',
      type:'contribution',value:{currency:'CNY',amountMinor:'1234',occurredOn:'2026-01-05'}}]};
  const locator={schemaVersion:'fundlix-pass-original-fixture-locator@1',mode:'synthetic',ownerId:owner,
    memberId:member,sourceType:document.sourceType,mediaType:'application/pdf',
    contentSha256:sha256(original),byteLength:original.length};
  archiveOriginalFixture(archive,{operation:'archive-original',locator},original);
  const args=[pass,archive,scope,document,extraction,locator,candidateId];
  const preview=()=>previewOriginalFixtureLink(...args);
  const confirm=confirmation=>prepareConfirmedOriginalFixtureLink(...args,confirmation);
  return{root,binding,material,envelope,session,vault,archive,pass,scope,original,document,extraction,
    locator,candidateId,args,preview,confirm,failOn(n){failAt=n;calls=0;}};
}

test('exact linked review digest is persisted atomically with the existing fact; cold verify proves same selected revision',t=>{
  const f=setup(t), before=snapshot(f.vault.directory), archived=snapshot(f.archive.directory);
  const draft=f.preview();
  assert.notEqual(draft.review.transcriptSha256,draft.review.locator.contentSha256);
  assert.equal(draft.review.transcriptSha256,f.document.contentSha256);
  assert.equal(draft.review.locator.contentSha256,sha256(f.original));
  assert.equal(draft.reviewSha256,digest(draft.review));
  assert.equal(draft.review.expectedGeneration,0);
  assert.equal(draft.input.provenance.evidenceSha256,draft.review.evidence.anchorSha256);
  assert.equal(JSON.stringify(draft).includes('supplied by reviewer'),false);
  assert.equal(JSON.stringify(draft).includes(f.original.toString('base64')),false);
  reject(()=>f.confirm({reviewSha256:'0'.repeat(64)}),'PASS_PREVIEW_CHANGED');
  reject(()=>f.confirm({}),'PASS_SELECTION_REQUIRED');
  reject(()=>verifyOriginalFixtureLink(f.pass,f.archive,selected(draft)),'PASS_LINK_UNKNOWN');
  assert.deepEqual(snapshot(f.vault.directory),before);
  const {packet,request}=f.confirm({reviewSha256:draft.reviewSha256});
  assert.deepEqual(packet,draft);
  assert.equal(request.operationId,draft.reviewSha256);
  reject(()=>verifyOriginalFixtureLink(f.pass,f.archive,{operation:'read-original',packet}),'PASS_SELECTION_REQUIRED');

  // Real core fault injection after the atomic append. Do not claim success
  // until independent receipt and original metadata have been verified.
  f.failOn(4);
  reject(()=>f.pass.create(request),'PASS_OUTCOME_UNKNOWN');
  f.failOn(0);
  const linked=verifyOriginalFixtureLink(f.pass,f.archive,selected(packet));
  assert.equal(linked.status,'confirmed-fixture-link');
  assert.equal(linked.record.revision,1);
  const receipt=f.pass.receipt({operationId:packet.reviewSha256});
  assert.equal(receipt.requestSha256,digest(['create',request]));
  assert.deepEqual(linked.record,receipt.changes[0]);
  const record=f.pass.read(read(linked.record.recordId));
  assert.equal(record.value.amountMinor,'1234');
  assert.equal(record.provenance.evidenceSha256,packet.review.evidence.anchorSha256);
  assert.deepEqual(f.pass.create(request),receipt);
  assert.equal(f.pass.verify().generation,1);
  assert.deepEqual(snapshot(f.archive.directory),archived);

  // Copy both existing encrypted stores and protected key artifact. The host
  // retains a review metadata packet, never the raw PDF or transcript text.
  const vault=join(f.root,'cold-facts'), archive=join(f.root,'cold-original'), key=join(f.root,'cold-key'), metadata=join(f.root,'cold-selection');
  for(const [from,to] of [[f.vault.directory,vault],[f.archive.directory,archive]]){
    mkdirSync(to,{mode:0o700});cpSync(from,to,{recursive:true});chmodSync(to,0o700);
  }
  writeFileSync(key,f.envelope,{mode:0o600,flag:'wx'});
  writeFileSync(metadata,JSON.stringify(selected(packet)),{mode:0o600,flag:'wx'});
  const script=`
    import {readFileSync} from 'node:fs';
    import {createProtectedFixtureSession} from ${JSON.stringify(pathToFileURL(resolve('src/security/protected-fixture-provider.mjs')).href)};
    import {openPass} from ${JSON.stringify(pathToFileURL(resolve('src/service/pass.mjs')).href)};
    import {verifyOriginalFixtureLink} from ${JSON.stringify(pathToFileURL(resolve('src/import/financial-fixture-link.mjs')).href)};
    const [vault,archive,key,metadata,rawBinding]=process.argv.slice(1);
    const binding=JSON.parse(rawBinding), selection=JSON.parse(readFileSync(metadata));
    const chunks=[];for await(const part of process.stdin)chunks.push(part);
    const material=Buffer.concat(chunks);for(const part of chunks)part.fill(0);
    const session=createProtectedFixtureSession(binding,readFileSync(key));
    try{
      session.unlock(material);
      const options={...binding,keyProvider:session.keyProvider};
      console.log(JSON.stringify(verifyOriginalFixtureLink(openPass({...options,directory:vault}),
        {...options,memberId:selection.packet.review.locator.memberId,directory:archive},selection)));
    }catch(error){console.error(JSON.stringify({code:error.code}));process.exitCode=1;}
    finally{material.fill(0);session.lock();}`;
  f.session.lock();
  const result=spawnSync(process.execPath,['--input-type=module','-e',script,vault,archive,key,metadata,JSON.stringify(f.binding)],
    {input:f.material,encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),linked);
  f.session.unlock(f.material);
  const oldRevision=f.pass.update({operationId:'correct-fact',expectedGeneration:1,recordId:record.recordId,
    expectedSha256:record.sha256,input:{...request.input,value:{...request.input.value,amountMinor:'1235'}}});
  assert.equal(oldRevision.changes[0].revision,2);
  reject(()=>verifyOriginalFixtureLink(f.pass,f.archive,selected(packet)),'PASS_RECORD_CONFLICT');
});

test('wrong hashes, scope, candidate, receipt and absent archive cannot create verified linkage',t=>{
  const f=setup(t), draft=f.preview(), before=snapshot(f.vault.directory);
  const changed=(index,value)=>f.args.map((v,i)=>i===index?value:v);
  reject(()=>previewOriginalFixtureLink(...changed(5,{...f.locator,contentSha256:'0'.repeat(64)})),'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  reject(()=>previewOriginalFixtureLink(...changed(5,{...f.locator,memberId:other})),'PASS_SCOPE_DENIED');
  reject(()=>previewOriginalFixtureLink(...changed(5,{...f.locator,sourceType:'insurance-policy'})),'PASS_SCOPE_DENIED');
  reject(()=>previewOriginalFixtureLink(...changed(6,'fixture-candidate-other')),'PASS_SCOPE_DENIED');
  reject(()=>previewOriginalFixtureLink(...changed(3,{...f.document,contentSha256:'1'.repeat(64)})),'PASS_DOCUMENT_INTEGRITY');
  const invalid={...draft,review:{...draft.review,candidateId:'fixture-candidate-other'}};
  reject(()=>verifyOriginalFixtureLink(f.pass,f.archive,selected(invalid)),'PASS_LINK_INVALID');
  assert.deepEqual(snapshot(f.vault.directory),before);
  const {packet,request}=f.confirm({reviewSha256:draft.reviewSha256});
  // Simulated caller bug: normal fact receipt uses the same operation ID, but
  // not the approved request. A matching operation ID alone proves nothing.
  f.pass.create({...request,input:{...request.input,value:{...request.input.value,amountMinor:'999'}}});
  const wrongCommitted=snapshot(f.vault.directory);
  reject(()=>verifyOriginalFixtureLink(f.pass,f.archive,selected(packet)),'PASS_LINK_INVALID');
  assert.deepEqual(snapshot(f.vault.directory),wrongCommitted);

  const second=setup(t), secondDraft=second.preview(), prepared=second.confirm({reviewSha256:secondDraft.reviewSha256});
  second.pass.create(prepared.request);
  const committed=snapshot(second.vault.directory);
  const removed=join(second.root,'removed-original');
  renameSync(second.archive.directory,removed);
  reject(()=>verifyOriginalFixtureLink(second.pass,second.archive,selected(prepared.packet)),'PASS_STORAGE_UNAVAILABLE');
  assert.deepEqual(snapshot(second.vault.directory),committed);
  // Previously confirmed fact remains independently committed. No cross-store
  // rollback or automatic retry is fabricated, and no verified link returns.
  assert.equal(second.pass.verify().active,1);
});


test('explicit v2 retains only confirmed link metadata and cold-recovers without a caller-held review packet',t=>{
  const f=setup(t), beforeArchive=snapshot(f.archive.directory);
  const draft=f.preview(), {packet,request}=f.confirm({reviewSha256:draft.reviewSha256});
  const factReceipt=f.pass.create(request), fact=factReceipt.changes[0];
  const expected=verifyOriginalFixtureLink(f.pass,f.archive,selected(packet));
  const beforeFacts=snapshot(f.vault.directory);
  const select={locator:f.locator,recordId:fact.recordId,expectedSha256:fact.sha256};
  const retain={operation:'retain-link-v2',...select,packet};
  const recover={operation:'recover-link-v2',...select};
  const originalFile=join(f.archive.directory,'generation-000000.sealed');
  const originalCiphertext=readFileSync(originalFile);

  assert.equal(typeof v2.retainOriginalFixtureLinkV2,'function');
  reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,f.archive,recover),'PASS_LINK_UNKNOWN');
  reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,{...retain,expectedSha256:'0'.repeat(64)}),'PASS_RECORD_CONFLICT');
  reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,{...retain,locator:{...f.locator,memberId:other}}),'PASS_SCOPE_DENIED');
  reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,{...retain,locator:{...f.locator,ownerId:'fixture-owner-other'}}),'PASS_SCOPE_DENIED');
  reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,{...retain,packet:{...packet,reviewSha256:'0'.repeat(64)}}),'PASS_LINK_INVALID');
  assert.deepEqual(snapshot(f.archive.directory),beforeArchive);
  assert.deepEqual(snapshot(f.vault.directory),beforeFacts);
  assert.deepEqual(v2.retainOriginalFixtureLinkV2(f.pass,f.archive,retain),expected);
  const after=snapshot(f.archive.directory);
  assert.deepEqual(after.map(x=>x.name),['generation-000000.sealed','generation-000001.sealed']);
  assert.deepEqual(readFileSync(originalFile),originalCiphertext);
  const association=unseal(readFileSync(join(f.archive.directory,'generation-000001.sealed')),f.archive);
  assert.equal(association.schemaVersion,'fundlix-pass-original-fixture-association@2');
  assert.equal(association.previousFileSha256,sha256(originalCiphertext));
  assert.equal(Object.hasOwn(association,'bytesBase64'),false);
  assert.equal(JSON.stringify(association).includes(f.original.toString('base64')),false);
  assert.equal(JSON.stringify(association).includes('independent original marker'),false);
  assert.equal(JSON.stringify(association).includes('supplied by reviewer'),false);
  assert.deepEqual(v2.retainOriginalFixtureLinkV2(f.pass,f.archive,retain),expected);
  assert.deepEqual(v2.recoverOriginalFixtureLinkV2(f.pass,f.archive,recover),expected);
  assert.deepEqual(v2.readOriginalFixtureV2(f.archive,{operation:'read-original-v2',locator:f.locator}),f.original);
  reject(()=>recoverOriginalFixtureReceipt(f.archive,{operation:'recover-receipt',locator:f.locator}),'PASS_INTEGRITY');
  assert.deepEqual(snapshot(f.archive.directory),after);
  assert.deepEqual(snapshot(f.vault.directory),beforeFacts);
  const exported=f.pass.exportRecords({members:[member],recordIds:[fact.recordId]});
  assert.equal(JSON.stringify(exported).includes(f.locator.contentSha256),false);

  const coldVault=join(f.root,'cold-v2-facts'), coldArchive=join(f.root,'cold-v2-archive'), key=join(f.root,'cold-v2-key');
  for(const [from,to] of [[f.vault.directory,coldVault],[f.archive.directory,coldArchive]]){
    mkdirSync(to,{mode:0o700});cpSync(from,to,{recursive:true});chmodSync(to,0o700);
  }
  writeFileSync(key,f.envelope,{mode:0o600,flag:'wx'});
  const script=`
    import {readFileSync} from 'node:fs';
    import {createProtectedFixtureSession} from ${JSON.stringify(pathToFileURL(resolve('src/security/protected-fixture-provider.mjs')).href)};
    import {openPass} from ${JSON.stringify(pathToFileURL(resolve('src/service/pass.mjs')).href)};
    import {recoverOriginalFixtureLinkV2,readOriginalFixtureV2} from ${JSON.stringify(pathToFileURL(resolve('src/import/financial-fixture-link.mjs')).href)};
    import {digest,sha256} from ${JSON.stringify(pathToFileURL(resolve('src/core/codec.mjs')).href)};
    const [vault,archive,key,bindingJSON,selectorJSON]=process.argv.slice(1);
    const binding=JSON.parse(bindingJSON), selector=JSON.parse(selectorJSON);
    const chunks=[];for await(const part of process.stdin)chunks.push(part);
    const material=Buffer.concat(chunks);for(const part of chunks)part.fill(0);
    const session=createProtectedFixtureSession(binding,readFileSync(key));
    let bytes;
    try {
      session.unlock(material);
      const common={...binding,keyProvider:session.keyProvider},raw={...common,memberId:selector.locator.memberId,directory:archive};
      const pass=openPass({...common,directory:vault});
      const link=recoverOriginalFixtureLinkV2(pass,raw,selector);
      bytes=readOriginalFixtureV2(raw,{operation:'read-original-v2',locator:selector.locator});
      console.log(digest([link,sha256(bytes),bytes.length]));
    } catch(error) { console.error(JSON.stringify({code:error.code}));process.exitCode=1; }
    finally{material.fill(0);bytes?.fill(0);session.lock();}`;
  f.session.lock();
  const result=spawnSync(process.execPath,['--input-type=module','-e',script,coldVault,coldArchive,key,JSON.stringify(f.binding),JSON.stringify(recover)],
    {input:f.material,encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),digest([expected,sha256(f.original),f.original.length]));
  assert.equal(result.stderr,'');
  assert.deepEqual(snapshot(coldArchive),after);
  assert.deepEqual(snapshot(coldVault),beforeFacts);
  f.session.unlock(f.material);

  // A corrupted delta denies both qualification and raw reads; restoring
  // an authenticated old prefix is still not evidence of retained linkage.
  const copiedLink=join(coldArchive,'generation-000001.sealed'), intact=readFileSync(copiedLink);
  const bad=JSON.parse(intact), tag=Buffer.from(bad.tag,'base64');
  tag[0]^=1;bad.tag=tag.toString('base64');
  writeFileSync(copiedLink,canonical(bad)+'\n');
  reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,{...f.archive,directory:coldArchive},recover),'PASS_INTEGRITY');
  reject(()=>v2.readOriginalFixtureV2({...f.archive,directory:coldArchive},
    {operation:'read-original-v2',locator:f.locator}),'PASS_INTEGRITY');
  writeFileSync(copiedLink,seal({...association,receiptSha256:'0'.repeat(64)},f.archive));
  reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,{...f.archive,directory:coldArchive},recover),'PASS_LINK_INVALID');
  writeFileSync(copiedLink,intact);
  reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,{...f.archive,keyProvider:()=>null},recover),'PASS_KEY_UNAVAILABLE');
  const wrongKey=randomBytes(32);
  try { reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,{...f.archive,keyProvider:()=>wrongKey},recover),'PASS_INTEGRITY'); }
  finally { wrongKey.fill(0); }
  // An authenticated old prefix is not proof of retention, and a corrected
  // fact cannot be silently associated with the originally confirmed revision.
  renameSync(copiedLink,join(f.root,'held-v2.sealed'));
  reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,{...f.archive,directory:coldArchive},recover),'PASS_LINK_UNKNOWN');
  assert.deepEqual(v2.readOriginalFixtureV2({...f.archive,directory:coldArchive},
    {operation:'read-original-v2',locator:f.locator}),f.original);
  const record=f.pass.read(read(fact.recordId));
  f.pass.update({operationId:'correct-v2-fact',expectedGeneration:f.pass.verify().generation,
    recordId:fact.recordId,expectedSha256:record.sha256,input:{...request.input,value:{...request.input.value,amountMinor:'1235'}}});
  reject(()=>v2.recoverOriginalFixtureLinkV2(f.pass,f.archive,recover),'PASS_RECORD_CONFLICT');
  assert.deepEqual(snapshot(f.archive.directory),after);
});


test('v2 lost publication acknowledgement recovers the exact association; a different committed packet never overwrites',t=>{
  const f=setup(t);
  const draft=f.preview(), {packet,request}=f.confirm({reviewSha256:draft.reviewSha256});
  const first=f.pass.create(request).changes[0];
  const wanted=verifyOriginalFixtureLink(f.pass,f.archive,selected(packet));
  const selector={locator:f.locator,recordId:first.recordId,expectedSha256:first.sha256};
  const retain={operation:'retain-link-v2',...selector,packet}, recover={operation:'recover-link-v2',...selector};
  const original=snapshot(f.archive.directory);
  const link=fs.linkSync;
  let published=false;
  fs.linkSync=(from,to)=>{
    const result=link(from,to);
    if(to===join(f.archive.directory,'generation-000001.sealed')){
      published=true;
      throw Object.assign(Error('fixture lost link acknowledgement'),{code:'EIO'});
    }
    return result;
  };
  syncBuiltinESMExports();
  try{reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,retain),'PASS_OUTCOME_UNKNOWN');}
  finally{fs.linkSync=link;syncBuiltinESMExports();}
  assert.equal(published,true);
  const after=snapshot(f.archive.directory);
  assert.deepEqual(after[0],original[0]);
  assert.equal(after.length,2);
  assert.deepEqual(v2.recoverOriginalFixtureLinkV2(f.pass,f.archive,recover),wanted);
  assert.deepEqual(v2.retainOriginalFixtureLinkV2(f.pass,f.archive,retain),wanted);

  // A second genuinely committed selected fact for the same invented original
  // is valid under v1 review while v2 only retains its single chosen association.
  // Use a separate transcript/candidate with a distinct evidence anchor/amount.
  const pages=[{page:1,lines:['fixture: contribution CNY 12.35 independently reviewed']}];
  const document={...f.document,pages,contentSha256:digest(pages)};
  const extraction={...f.extraction,contentSha256:document.contentSha256,
    rows:[{...f.extraction.rows[0],value:{...f.extraction.rows[0].value,amountMinor:'1235'}}]};
  // V1 intentionally cannot verify its raw archive once v2 is present, so
  // prepare the independent committed comparison from the intact gen0 copy.
  const beforeArchive=join(f.root,'comparison-v1');
  mkdirSync(beforeArchive,{mode:0o700});
  writeFileSync(join(beforeArchive,'generation-000000.sealed'),
    readFileSync(join(f.archive.directory,'generation-000000.sealed')),{mode:0o600,flag:'wx'});
  const oldArchive={...f.archive,directory:beforeArchive};
  const args=[f.pass,oldArchive,f.scope,document,extraction,f.locator,f.candidateId];
  const comparison=previewOriginalFixtureLink(...args);
  const alternate=prepareConfirmedOriginalFixtureLink(...args,{reviewSha256:comparison.reviewSha256});
  const second=f.pass.create(alternate.request).changes[0];
  assert.equal(verifyOriginalFixtureLink(f.pass,oldArchive,selected(alternate.packet)).record.recordId,second.recordId);
  const factBefore=snapshot(f.vault.directory);
  reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,{operation:'retain-link-v2',locator:f.locator,
    recordId:second.recordId,expectedSha256:second.sha256,packet:alternate.packet}),'PASS_LINK_CONFLICT');
  assert.deepEqual(v2.recoverOriginalFixtureLinkV2(f.pass,f.archive,recover),wanted);
  assert.deepEqual(snapshot(f.archive.directory),after);
  assert.deepEqual(snapshot(f.vault.directory),factBefore);
});

test('v2 rejects an unbounded candidate identifier even with a matching synthetic ordinary receipt',t=>{
  const f=setup(t), prior=f.preview();
  const review={...prior.review,candidateId:{label:'fixture: unexpected identifier shape'}};
  const reviewSha256=digest(review), packet={...prior,review,reviewSha256};
  // A trusted caller can fabricate an ordinary create identity. The old
  // verifier proves correspondence, not authentic candidate-review authority.
  const ordinary=f.pass.create({operationId:reviewSha256,
    expectedGeneration:review.expectedGeneration,input:packet.input});
  const fact=ordinary.changes[0], old=snapshot(f.archive.directory), records=snapshot(f.vault.directory);
  assert.equal(verifyOriginalFixtureLink(f.pass,f.archive,selected(packet)).status,'confirmed-fixture-link');
  reject(()=>v2.retainOriginalFixtureLinkV2(f.pass,f.archive,{operation:'retain-link-v2',
    locator:f.locator,recordId:fact.recordId,expectedSha256:fact.sha256,packet}),'PASS_LINK_INVALID');
  assert.deepEqual(snapshot(f.archive.directory),old);
  assert.deepEqual(snapshot(f.vault.directory),records);
});
