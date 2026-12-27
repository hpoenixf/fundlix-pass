import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, cpSync, copyFileSync, chmodSync, existsSync, statSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { archiveOriginalFixture, recoverOriginalFixtureReceipt, readOriginalFixture } from '../src/import/financial-original-fixture.mjs';
import { previewFinancialDocument, readFinancialDocumentState, prepareFinancialDocumentCreate, selectFinancialSummary } from '../src/import/financial-document.mjs';
import { owner, member, other, memory, newRequest, read, workspace } from './fixtures.mjs';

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

const snapshot = dir => readdirSync(dir).sort().map(name=>({name,sha:sha256(readFileSync(join(dir,name)))}));
const reject = (fn,code)=>assert.throws(fn,{code});
const selected=(operation,locator)=>({operation,locator});
const locatorFor=(bytes,sourceType,memberId=member)=>({
  schemaVersion:'fundlix-pass-original-fixture-locator@1',mode:'synthetic',ownerId:owner,
  memberId,sourceType,mediaType:'application/pdf',contentSha256:sha256(bytes),byteLength:bytes.length
});

test('explicit protected original preservation and separate ordinary facts; exact cold recovery',t=>{
  const root=workspace(t), keyFile=join(root,'protected-key.json');
  const binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-binary-proof'};
  const material=randomBytes(32);
  const envelope=createProtectedFixtureEnvelope(binding,material);
  writeFileSync(keyFile,envelope,{mode:0o600,flag:'wx'});
  const session=createProtectedFixtureSession(binding,envelope);
  t.after(()=>{session.lock();material.fill(0);});
  const archive={...binding,memberId:member,directory:join(root,'original'),keyProvider:session.keyProvider};
  const vault={...binding,directory:join(root,'facts'),keyProvider:session.keyProvider};
  const marker='fixture: contribution CNY 12.34 hidden originalonly';
  const bytes=tinyFixturePdf(marker);
  const locator=locatorFor(bytes,'investment-statement');
  const createRequest=selected('archive-original',locator);
  const readRequest=selected('read-original',locator);
  const receiptRequest=selected('recover-receipt',locator);
  reject(()=>archiveOriginalFixture(archive,createRequest,bytes),'PASS_KEY_UNAVAILABLE');
  assert.equal(existsSync(archive.directory),false);
  session.unlock(material);
  assert.equal(existsSync(archive.directory),false);
  reject(()=>archiveOriginalFixture(archive,readRequest,bytes),'PASS_SELECTION_REQUIRED');
  reject(()=>archiveOriginalFixture({...archive,mode:'real'},createRequest,bytes),'PASS_SYNTHETIC_ONLY');
  reject(()=>archiveOriginalFixture({...archive,keyId:'fixture-key-cli'},createRequest,bytes),'PASS_KEY_REQUIRED');
  reject(()=>archiveOriginalFixture(archive,createRequest,tinyFixturePdf('fixture: different original')),'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  assert.equal(existsSync(archive.directory),false);
  const result=archiveOriginalFixture(archive,createRequest,bytes);
  assert.deepEqual(result,{schemaVersion:'fundlix-pass-original-fixture@1',status:'archived',locator});
  const initial=snapshot(archive.directory);
  assert.deepEqual(initial.map(x=>x.name),['generation-000000.sealed']);
  assert.equal(statSync(archive.directory).mode&0o777,0o700);
  const file=join(archive.directory,initial[0].name);
  assert.equal(statSync(file).mode&0o777,0o600);
  const cipher=readFileSync(file);
  assert.equal(cipher.includes(bytes),false);
  assert.equal(cipher.includes(marker),false);
  assert.equal(cipher.includes(bytes.toString('base64')),false);
  assert.deepEqual(archiveOriginalFixture(archive,createRequest,bytes),result);
  assert.deepEqual(recoverOriginalFixtureReceipt(archive,receiptRequest),result);
  assert.deepEqual(readOriginalFixture(archive,readRequest),bytes);
  reject(()=>readOriginalFixture(archive,receiptRequest),'PASS_SELECTION_REQUIRED');
  reject(()=>readOriginalFixture(archive,{locator}),'PASS_SELECTION_REQUIRED');
  reject(()=>readOriginalFixture(archive,selected('read-original',{...locator,memberId:other})),'PASS_SCOPE_DENIED');
  reject(()=>readOriginalFixture({...archive,memberId:other},selected('read-original',{...locator,memberId:other})),'PASS_SCOPE_DENIED');
  reject(()=>readOriginalFixture(archive,selected('read-original',{...locator,contentSha256:'0'.repeat(64)})),'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  reject(()=>readOriginalFixture({...archive,keyId:'fixture-key-other'},readRequest),'PASS_SCOPE_DENIED');
  reject(()=>readOriginalFixture({...archive,ownerId:'fixture-owner-other'},selected('read-original',{...locator,ownerId:'fixture-owner-other'})),'PASS_SCOPE_DENIED');
  const different=tinyFixturePdf('fixture: other bytes');
  reject(()=>archiveOriginalFixture(archive,selected('archive-original',locatorFor(different,'investment-statement')),different),'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  assert.deepEqual(snapshot(archive.directory),initial);

  // A reviewed, invented extraction is independent from the raw archive. No
  // OCR claim; its transcript content hash and original-byte hash differ.
  initPass(vault,{members:[member,other]});
  const pass=openPass(vault);
  const scope={mode:'synthetic',ownerId:owner,members:[member]};
  const pages=[{page:1,lines:[marker]}];
  const document={schemaVersion:'fundlix-pass-fixture-document@1',mode:'synthetic',ownerId:owner,
    sourceType:'investment-statement',asOf:'2026-01-31',pages,contentSha256:digest(pages)};
  assert.notEqual(document.contentSha256,locator.contentSha256);
  const extraction={schemaVersion:'fundlix-pass-financial-extraction@1',contentSha256:document.contentSha256,
    rows:[{candidateId:'fixture-candidate-contribution',memberId:member,page:1,line:1,certainty:'stated',
      type:'contribution',value:{currency:'CNY',amountMinor:'1234',occurredOn:'2026-01-05'}}]};
  const preview=previewFinancialDocument(scope,document,extraction,readFinancialDocumentState(pass,scope));
  const request=prepareFinancialDocumentCreate(scope,document,extraction,readFinancialDocumentState(pass,scope),
    {previewSha256:preview.sha256,candidateId:extraction.rows[0].candidateId});
  const ledger=pass.create({operationId:'confirmed-extraction',...request});
  const listed=pass.read(read(ledger.changes[0].recordId));
  assert.equal(listed.provenance.evidenceSha256,preview.rows[0].evidence.anchorSha256);
  const memo=pass.create(newRequest(1,'memo',memory()));
  const facts=pass.list({members:[member],kind:null,includeDeleted:false});
  const ordinaryExport=pass.exportRecords({members:[member],recordIds:[listed.recordId,memo.changes[0].recordId]});
  const brief=pass.startupBriefing({memberId:member,records:[{recordId:memo.changes[0].recordId,
    expectedSha256:memo.changes[0].sha256}],format:'json'});
  const summary=selectFinancialSummary(pass,scope,{recordId:listed.recordId,memberId:member,
    expectedSha256:listed.sha256,fields:['amount']});
  assert.deepEqual(summary.fields.amount,{minor:'1234',currency:'CNY'});
  for(const output of [facts,ordinaryExport,brief,summary,result]){
    const json=JSON.stringify(output);
    assert.equal(json.includes('originalonly'),false);
    assert.equal(json.includes(bytes.toString('base64')),false);
    assert.equal(json.includes(archive.directory),false);
  }
  // Using the ordinary vault as an original archive cannot replace a generation.
  const ordinaryBefore=snapshot(vault.directory);
  assert.throws(()=>archiveOriginalFixture({...archive,directory:vault.directory},createRequest,bytes));
  assert.deepEqual(snapshot(vault.directory),ordinaryBefore);

  session.lock();
  reject(()=>readOriginalFixture(archive,readRequest),'PASS_KEY_UNAVAILABLE');
  reject(()=>recoverOriginalFixtureReceipt(archive,receiptRequest),'PASS_KEY_UNAVAILABLE');
  assert.deepEqual(snapshot(archive.directory),initial);
  const restored=join(root,'cold-original'), restoredKey=join(root,'cold-key');
  mkdirSync(restored,{mode:0o700});
  cpSync(archive.directory,restored,{recursive:true,preserveTimestamps:true});
  chmodSync(restored,0o700);
  copyFileSync(keyFile,restoredKey);chmodSync(restoredKey,0o600);
  const script=`
    import {readFileSync} from 'node:fs';
    import {createProtectedFixtureSession} from ${JSON.stringify(pathToFileURL(resolve('src/security/protected-fixture-provider.mjs')).href)};
    import {recoverOriginalFixtureReceipt,readOriginalFixture} from ${JSON.stringify(pathToFileURL(resolve('src/import/financial-original-fixture.mjs')).href)};
    const [directory,protectedFile,rawBinding,rawLocator]=process.argv.slice(1);
    const binding=JSON.parse(rawBinding), locator=JSON.parse(rawLocator);
    const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk);
    const unlock=Buffer.concat(chunks);for(const chunk of chunks)chunk.fill(0);
    const session=createProtectedFixtureSession(binding,readFileSync(protectedFile));
    try{
      session.unlock(unlock);
      const options={...binding,directory,memberId:locator.memberId,keyProvider:session.keyProvider};
      const result=recoverOriginalFixtureReceipt(options,{operation:'recover-receipt',locator});
      const bytes=readOriginalFixture(options,{operation:'read-original',locator});
      console.log(JSON.stringify({result,bytes:bytes.toString('base64')}));
    }catch(error){
      console.error(JSON.stringify({code:error.code}));process.exitCode=1;
    }finally{unlock.fill(0);session.lock();}`;
  const cold=input=>spawnSync(process.execPath,['--input-type=module','-e',script,restored,restoredKey,
    JSON.stringify(binding),JSON.stringify(locator)],{input,encoding:'utf8',timeout:10000});
  const wrongMaterial=randomBytes(32);
  const denied=cold(wrongMaterial);wrongMaterial.fill(0);
  assert.equal(denied.status,1);assert.equal(denied.stdout,'');
  assert.deepEqual(JSON.parse(denied.stderr),{code:'PASS_INTEGRITY'});
  const actual=cold(material);
  assert.equal(actual.status,0,actual.stderr);
  const recovered=JSON.parse(actual.stdout);
  assert.deepEqual(recovered.result,result);
  assert.deepEqual(Buffer.from(recovered.bytes,'base64'),bytes);
  assert.deepEqual(snapshot(restored),initial);
  assert.deepEqual(readFileSync(restoredKey),envelope);
  assert.deepEqual(snapshot(archive.directory),initial);
});

test('bounded insurance original denies malformed, wrong-key, corrupt and missing archive; no writes',t=>{
  const root=workspace(t), binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-policy-proof'};
  const material=randomBytes(32), wrongMaterial=randomBytes(32);
  const session=createProtectedFixtureSession(binding,createProtectedFixtureEnvelope(binding,material));
  t.after(()=>{session.lock();material.fill(0);wrongMaterial.fill(0);});
  session.unlock(material);
  const options={...binding,memberId:other,directory:join(root,'policy-original'),keyProvider:session.keyProvider};
  const bytes=tinyFixturePdf('fixture: invented policy coverage');
  const locator=locatorFor(bytes,'insurance-policy',other);
  const archiveRequest=selected('archive-original',locator), readRequest=selected('read-original',locator);
  const malformed=Buffer.from('not a fixture PDF\n');
  reject(()=>archiveOriginalFixture(options,selected('archive-original',locatorFor(malformed,'insurance-policy',other)),malformed),'PASS_DOCUMENT_INVALID');
  reject(()=>archiveOriginalFixture(options,selected('archive-original',{...locator,byteLength:16385}),bytes),'PASS_SELECTION_REQUIRED');
  reject(()=>archiveOriginalFixture(options,selected('archive-original',{...locator,sourceType:'unknown'}),bytes),'PASS_SELECTION_REQUIRED');
  reject(()=>archiveOriginalFixture(options,{...archiveRequest,extra:'not permitted'},bytes),'PASS_SELECTION_REQUIRED');
  assert.equal(existsSync(options.directory),false);
  reject(()=>readOriginalFixture(options,readRequest),'PASS_STORAGE_UNAVAILABLE');
  assert.equal(existsSync(options.directory),false);
  const result=archiveOriginalFixture(options,archiveRequest,bytes);
  assert.deepEqual(readOriginalFixture(options,readRequest),bytes);
  const before=snapshot(options.directory);
  const wrong=createProtectedFixtureSession(binding,createProtectedFixtureEnvelope(binding,wrongMaterial));
  wrong.unlock(wrongMaterial);t.after(()=>wrong.lock());
  reject(()=>readOriginalFixture({...options,keyProvider:wrong.keyProvider},readRequest),'PASS_INTEGRITY');
  assert.deepEqual(snapshot(options.directory),before);
  function copy(name){
    const directory=join(root,name);
    mkdirSync(directory,{mode:0o700});cpSync(options.directory,directory,{recursive:true});
    chmodSync(directory,0o700);
    const file=join(directory,before[0].name);chmodSync(file,0o600);
    return {directory,file};
  }
  const corrupt=copy('corrupt');
  const sealed=JSON.parse(readFileSync(corrupt.file));
  const tag=Buffer.from(sealed.tag,'base64');tag[0]^=1;sealed.tag=tag.toString('base64');
  writeFileSync(corrupt.file,canonical(sealed)+'\n');
  const corruptBefore=snapshot(corrupt.directory);
  reject(()=>readOriginalFixture({...options,directory:corrupt.directory},readRequest),'PASS_INTEGRITY');
  reject(()=>archiveOriginalFixture({...options,directory:corrupt.directory},archiveRequest,bytes),'PASS_INTEGRITY');
  assert.deepEqual(snapshot(corrupt.directory),corruptBefore);
  const missing=copy('missing');
  unlinkSync(missing.file);
  reject(()=>readOriginalFixture({...options,directory:missing.directory},readRequest),'PASS_VAULT_INCOMPLETE');
  reject(()=>archiveOriginalFixture({...options,directory:missing.directory},archiveRequest,bytes),'PASS_VAULT_INCOMPLETE');
  assert.deepEqual(snapshot(missing.directory),[]);
  assert.deepEqual(recoverOriginalFixtureReceipt(options,selected('recover-receipt',locator)),result);
  assert.deepEqual(snapshot(options.directory),before);
});

// Track only the exact invented document bytes in this test process. This
// checks owned Buffer cleanup, not garbage collection or process erasure.
test('owned original byte copies are wiped after metadata operations and denied validation',t=>{
  const root=workspace(t), binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-original-cleanup'};
  const material=randomBytes(32), session=createProtectedFixtureSession(binding,createProtectedFixtureEnvelope(binding,material));
  t.after(()=>{session.lock();material.fill(0);});session.unlock(material);
  const options={...binding,memberId:member,directory:join(root,'original'),keyProvider:session.keyProvider};
  const bytes=tinyFixturePdf('fixture: invented original buffer cleanup');
  const locator=locatorFor(bytes,'investment-statement'), before=Buffer.from(bytes), base64=bytes.toString('base64');
  function tracked(fn){
    const original=Buffer.from, copies=[];
    Buffer.from=function(value,...args){
      const result=Reflect.apply(original,this,[value,...args]);
      if((Buffer.isBuffer(value)&&value.equals(before))||(value===base64&&args[0]==='base64'))copies.push(result);
      return result;
    };
    try{return {value:fn(),copies};}finally{Buffer.from=original;}
  }
  const wiped=(copies,returned)=>{
    assert.ok(copies.length>0);
    for(const buf of copies)if(buf!==returned)assert.equal(buf.every(byte=>byte===0),true);
    assert.deepEqual(bytes,before);
  };
  wiped(tracked(()=>reject(()=>archiveOriginalFixture(options,selected('archive-original',{...locator,contentSha256:'0'.repeat(64)}),bytes),'PASS_DOCUMENT_ARCHIVE_CONFLICT')).copies);
  assert.equal(existsSync(options.directory),false);
  const archived=tracked(()=>archiveOriginalFixture(options,selected('archive-original',locator),bytes));
  wiped(archived.copies);
  const recovered=tracked(()=>recoverOriginalFixtureReceipt(options,selected('recover-receipt',locator)));
  assert.deepEqual(recovered.value,archived.value);wiped(recovered.copies);
  const raw=tracked(()=>readOriginalFixture(options,selected('read-original',locator)));
  assert.deepEqual(raw.value,before);assert.ok(raw.copies.includes(raw.value));wiped(raw.copies,raw.value);
  raw.value.fill(0);
});
