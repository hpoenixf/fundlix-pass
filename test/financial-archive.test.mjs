import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import {
  archiveFinancialFixture, recoverFinancialFixtureReceipt, readArchivedFinancialFixture,
  previewFinancialDocument, readFinancialDocumentState, prepareFinancialDocumentCreate, selectFinancialSummary
} from '@fundlix/pass/financial-document';
import { fixture, owner, member, read, workspace } from './fixtures.mjs';
import { initializeGenerations, generations } from '../src/storage/generations.mjs';

const pages = [{page:1,lines:['fixture: contribution CNY 1.23']}];
const document = {schemaVersion:'fundlix-pass-fixture-document@1',mode:'synthetic',ownerId:owner,
  sourceType:'investment-statement',asOf:'2026-01-31',pages,contentSha256:digest(pages)};
const originalBytes = Buffer.from(canonical(document));
const selection = {documentSha256:document.contentSha256,originalSha256:sha256(originalBytes)};
function options(t) {
  const key = randomBytes(32);
  return {mode:'synthetic',ownerId:owner,keyId:'fixture-key-archive',
    keyProvider:()=>key,directory:join(workspace(t),'an-original')};
}

test('separate fixture archive provides stable receipt and requires explicitly selected original; ledger sees only its anchor', t => {
  const archive = options(t), vault = fixture(t);
  const receipt = archiveFinancialFixture(archive,originalBytes);
  assert.deepEqual(receipt,{schemaVersion:'fundlix-pass-fixture-archive@1',
    mode:'synthetic',status:'archived',ownerId:owner,originalFormat:'canonical-financial-transcript-json@1',sourceType:'investment-statement',
    asOf:'2026-01-31',...selection});
  assert.deepEqual(archiveFinancialFixture(archive,originalBytes),receipt);
  assert.deepEqual(recoverFinancialFixtureReceipt(archive,selection),receipt);
  assert.deepEqual(readdirSync(archive.directory),['generation-000000.sealed']);
  const file=join(archive.directory,'generation-000000.sealed');
  const sealed=readFileSync(file);
  assert.equal(statSync(archive.directory).mode&0o777,0o700);
  assert.equal(statSync(file).mode&0o777,0o600);
  assert.equal(sealed.includes(originalBytes),false);
  assert.equal(sealed.includes(pages[0].lines[0]),false);
  for(const value of [pages[0].lines[0],archive.directory])
    assert.equal(JSON.stringify(receipt).includes(value),false);
  assert.deepEqual(readArchivedFinancialFixture(archive,selection),originalBytes);
  assert.throws(()=>readArchivedFinancialFixture(archive,{documentSha256:selection.documentSha256}),
    {code:'PASS_SELECTION_REQUIRED'});
  assert.throws(()=>readArchivedFinancialFixture(archive,{...selection,originalSha256:'0'.repeat(64)}),
    {code:'PASS_DOCUMENT_ARCHIVE_CONFLICT'});
  assert.throws(()=>recoverFinancialFixtureReceipt({...archive,ownerId:'fixture-owner-foreign'},selection),
    {code:'PASS_SCOPE_DENIED'});
  assert.throws(()=>readArchivedFinancialFixture({...archive,keyProvider:()=>randomBytes(32)},selection),
    {code:'PASS_INTEGRITY'});
  assert.throws(()=>archiveFinancialFixture(archive,Buffer.from(canonical({...document,asOf:'2026-02-01'}))),
    {code:'PASS_DOCUMENT_ARCHIVE_CONFLICT'});
  assert.deepEqual(readFileSync(file),sealed);
  const scope={mode:'synthetic',ownerId:owner,members:[member]};
  const doc=JSON.parse(readArchivedFinancialFixture(archive,selection));
  const extraction={schemaVersion:'fundlix-pass-financial-extraction@1',contentSha256:doc.contentSha256,
    rows:[{candidateId:'fixture-candidate-contribution',memberId:member,page:1,line:1,certainty:'stated',
      type:'contribution',value:{currency:'CNY',amountMinor:'123',occurredOn:'2026-01-05'}}]};
  const current=readFinancialDocumentState(vault.pass,scope), preview=previewFinancialDocument(scope,doc,extraction,current);
  const prepared=prepareFinancialDocumentCreate(scope,doc,extraction,current,
    {previewSha256:preview.sha256,candidateId:extraction.rows[0].candidateId});
  const committed=vault.pass.create({operationId:'archive-confirmation',...prepared});
  const id=committed.changes[0].recordId, record=vault.pass.read(read(id));
  assert.equal(record.provenance.evidenceSha256,preview.rows[0].evidence.anchorSha256);
  assert.equal(preview.rows[0].evidence.documentSha256,selection.documentSha256);
  assert.deepEqual(selectFinancialSummary(vault.pass,scope,{recordId:id,memberId:member,
    expectedSha256:record.sha256,fields:['amount']}),
    {mode:'synthetic',kind:'ledger',fields:{amount:{minor:'123',currency:'CNY'}}});
  assert.equal(JSON.stringify(vault.pass.exportRecords({members:[member],recordIds:[id]}))
    .includes(pages[0].lines[0]),false);
  assert.deepEqual(recoverFinancialFixtureReceipt(archive,selection),receipt);
});

test('archive refuses real/ambiguous input or an ordinary existing vault before any write',t=>{
  const archive=options(t);
  for(const bytes of [Buffer.from('%PDF-1.7'),Buffer.concat([originalBytes,Buffer.from('\n')]),
    Buffer.from(canonical({...document,mode:'real'})),
    Buffer.from(canonical({...document,ownerId:'fixture-owner-foreign'})),
    Buffer.from(canonical({...document,contentSha256:'0'.repeat(64)}))]){
    assert.throws(()=>archiveFinancialFixture(archive,bytes));
    assert.equal(existsSync(archive.directory),false);
  }
  const vault=fixture(t);
  const before=vault.pass.verify();
  assert.throws(()=>archiveFinancialFixture({...vault.options},originalBytes));
  assert.deepEqual(vault.pass.verify(),before);
});

// This is ONLY an independent storage primitive qualification. The fixture
// archive public SDK remains transcript-only. Invent one complete, tiny PDF
// locally with an ASCII stream, binary marker and actual xref offsets. No
// PDF library, viewer, extraction, or arbitrary user file is involved.
function tinyFixturePdf() {
  const chunks=[Buffer.from('%PDF-1.4\n%', 'ascii'),Buffer.from([0xe2,0xe3,0xcf,0xd3,0x0a])];
  const at=()=>chunks.reduce((n,b)=>n+b.length,0);
  const offsets=[];
  const object=(n,body)=>{
    offsets[n]=at();
    chunks.push(Buffer.from(n+' 0 obj\n'+body+'\nendobj\n','ascii'));
  };
  const stream='BT /F1 12 Tf 30 100 Td (fixture: example only) Tj ET\n';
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
test('storage primitive independently roundtrips bounded invented PDF bytes without a PDF ingress API',t=>{
  const original=tinyFixturePdf(), binding=options(t);
  assert.ok(original.length<4096);
  const state={schemaVersion:'fixture-opaque-storage-proof@1',generation:0,previousFileSha256:null,
    originalSha256:sha256(original),bytesBase64:original.toString('base64')};
  // Specific to this synthetic proof; not a public PDF validator or format.
  const validateState=(value,prior)=>{
    assert.equal(prior,null);
    assert.deepEqual(value,state);
    assert.ok(value.bytesBase64.length<=4096*4/3+4);
    assert.equal(sha256(Buffer.from(value.bytesBase64,'base64')),value.originalSha256);
  };
  const storageOptions={...binding,validateState};
  initializeGenerations(storageOptions,state);
  const disk=readFileSync(join(binding.directory,'generation-000000.sealed'));
  assert.equal(disk.includes(original),false);
  assert.equal(disk.includes('fixture: example only'),false);
  const retrieved=generations(storageOptions).read({durable:true}).state;
  assert.deepEqual(Buffer.from(retrieved.bytesBase64,'base64'),original);
  const unsupported=options(t);
  assert.throws(()=>archiveFinancialFixture(unsupported,original),{code:'PASS_DOCUMENT_INVALID'});
  assert.equal(existsSync(unsupported.directory),false);
});


test('corrupted encrypted fixture archive cannot yield a recovered receipt or original',t=>{
  const archive=options(t);
  archiveFinancialFixture(archive,originalBytes);
  const file=join(archive.directory,'generation-000000.sealed');
  const sealed=JSON.parse(readFileSync(file));
  sealed.tag=Buffer.alloc(16).toString('base64');
  writeFileSync(file,canonical(sealed)+'\n');
  assert.throws(()=>recoverFinancialFixtureReceipt(archive,selection),{code:'PASS_INTEGRITY'});
  assert.throws(()=>readArchivedFinancialFixture(archive,selection),{code:'PASS_INTEGRITY'});
  assert.throws(()=>archiveFinancialFixture(archive,originalBytes),{code:'PASS_INTEGRITY'});
});

test('concurrent separate process fixture archive writers leave one complete immutable generation',async t=>{
  // Only the public demonstration binding is passed to these synthetic children.
  const directory=join(workspace(t),'race-original'), keyId='fixture-key-cli';
  const {syntheticPassOptions}=await import('../src/synthetic.mjs');
  const script=`
    import {archiveFinancialFixture} from ${JSON.stringify(pathToFileURL(resolve('src/import/financial-document.mjs')).href)};
    import {syntheticPassOptions} from ${JSON.stringify(pathToFileURL(resolve('src/synthetic.mjs')).href)};
    const chunks=[];
    for await(const chunk of process.stdin) chunks.push(chunk);
    try {
      const value=archiveFinancialFixture(syntheticPassOptions(process.argv[1],process.argv[2]),Buffer.concat(chunks));
      console.log(JSON.stringify(value));
    } catch(error) {
      console.error(JSON.stringify({code:error.code}));
      process.exitCode=1;
    }`;
  const writer=()=>new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--input-type=module','-e',script,directory,owner],{stdio:['pipe','pipe','pipe']});
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>stdout+=chunk);
    child.stderr.on('data',chunk=>stderr+=chunk);
    child.once('error',reject);
    child.once('close',status=>resolve({status,stdout,stderr}));
    child.stdin.end(originalBytes);
  });
  const results=await Promise.all([writer(),writer()]);
  const successes=results.filter(r=>r.status===0);
  assert.ok(successes.length>=1);
  const opts=syntheticPassOptions(directory,owner);
  assert.equal(opts.keyId,keyId);
  const durable=recoverFinancialFixtureReceipt(opts,selection);
  for(const answer of successes) assert.deepEqual(JSON.parse(answer.stdout),durable);
  for(const failure of results.filter(r=>r.status!==0)){
    assert.equal(failure.stdout,'');
    // One writer may observe the new directory before the first link. It must
    // not try to initialize it again or fabricate a success receipt.
    assert.equal(JSON.parse(failure.stderr).code,'PASS_VAULT_INCOMPLETE');
  }
  assert.deepEqual(readdirSync(directory),['generation-000000.sealed']);
  assert.deepEqual(readArchivedFinancialFixture(opts,selection),originalBytes);
});
