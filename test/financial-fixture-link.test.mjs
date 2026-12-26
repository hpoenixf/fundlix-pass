import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cpSync, chmodSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { archiveOriginalFixture } from '../src/import/financial-original-fixture.mjs';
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
