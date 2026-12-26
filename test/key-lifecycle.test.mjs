import test from 'node:test';
import assert from 'node:assert/strict';
import { Decipheriv, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { seal, unseal } from '../src/security/sealed.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import {
  archiveFinancialFixture, recoverFinancialFixtureReceipt, readArchivedFinancialFixture
} from '../src/import/financial-document.mjs';
import { workspace, owner, member, memory, newRequest, read } from './fixtures.mjs';

test('temporary fixture plaintext buffer is wiped even when external key supply denies sealing',()=>{
  const state={message:'fixture: cleanup boundary'}, text=canonical(state);
  const from=Buffer.from;
  let captured;
  // Isolated synchronous probe: retain only this known fixture's local
  // plaintext allocation to observe the best-effort wipe. Not a heap-erasure claim.
  Buffer.from=function(value,...args){
    const output=from.call(this,value,...args);
    if(value===text && args[0]==='utf8') captured=output;
    return output;
  };
  try{
    assert.throws(()=>seal(state,{ownerId:owner,keyId:'fixture-key-cleanup',keyProvider:()=>null}),
      {code:'PASS_KEY_UNAVAILABLE'});
  }finally{
    Buffer.from=from;
  }
  assert.ok(captured);
  assert.ok(captured.every(value=>value===0),'temporary plaintext must be wiped on denial');
});

test('unseal wipes the allocated decipher chunk when authentication rejects a tampered fixture tag',()=>{
  const state={message:'fixture: authenticated cleanup'}, supplied=randomBytes(32);
  const binding={ownerId:owner,keyId:'fixture-key-auth-cleanup',keyProvider:()=>supplied};
  const valid=seal(state,binding);
  assert.deepEqual(unseal(valid,binding),state);
  const envelope=JSON.parse(valid);
  const tag=Buffer.from(envelope.tag,'base64');
  tag[0]^=1;
  envelope.tag=tag.toString('base64');
  const tampered=Buffer.from(canonical(envelope)+'\n');
  const update=Decipheriv.prototype.update;
  let captured;
  let matchedFixture=false;
  // Synchronous probe of the real standard-library update result; final()
  // still performs the actual GCM authentication and rejects this envelope.
  Decipheriv.prototype.update=function(...args){
    const output=update.apply(this,args);
    captured=output;
    matchedFixture=output.equals(Buffer.from(canonical(state),'utf8'));
    return output;
  };
  try{
    assert.throws(()=>unseal(tampered,binding),{code:'PASS_INTEGRITY'});
  }finally{
    Decipheriv.prototype.update=update;
  }
  assert.equal(matchedFixture,true,'the real update allocated the expected fixture plaintext');
  assert.ok(captured?.length);
  assert.ok(captured.every(value=>value===0),'unauthenticated temporary chunk must be wiped');
  assert.deepEqual(unseal(valid,binding),state);
});

test('external fixture key lock denies an already-open vault and archive; authorized restore keeps exact records and receipts',t=>{
  const root=workspace(t),directory=join(root,'vault'),archiveDir=join(root,'archive');
  const supplied=randomBytes(32), originalKey=Buffer.from(supplied), keyId='fixture-key-lifecycle';
  let unlocked=true;
  const keyProvider=({ownerId,keyId:requestedId})=>{
    assert.equal(ownerId,owner);
    assert.equal(requestedId,keyId);
    return unlocked?supplied:null;
  };
  const opts={mode:'synthetic',ownerId:owner,keyId,keyProvider,directory};
  const archive={...opts,directory:archiveDir};
  initPass(opts,{members:[member]});
  const pass=openPass(opts);
  const receipt=pass.create(newRequest(0,'fixture-created',memory()));
  const recordId=receipt.changes[0].recordId;
  const current=pass.read(read(recordId)), before=pass.verify();
  const pages=[{page:1,lines:['fixture: local policy only']}];
  const document={schemaVersion:'fundlix-pass-fixture-document@1',mode:'synthetic',ownerId:owner,
    sourceType:'insurance-policy',asOf:'2026-01-31',pages,contentSha256:digest(pages)};
  const original=Buffer.from(canonical(document));
  const selection={documentSha256:document.contentSha256,originalSha256:sha256(original)};
  const archived=archiveFinancialFixture(archive,original);
  const files=readdirSync(directory).sort();
  const snapshots=files.map(file=>readFileSync(join(directory,file)));
  const archiveFile=join(archiveDir,'generation-000000.sealed');
  const archiveSnapshot=readFileSync(archiveFile);

  unlocked=false;
  for (const call of [
    ()=>openPass(opts),()=>pass.verify(),()=>pass.read(read(recordId)),
    ()=>pass.receipt({operationId:'fixture-created'}),
    ()=>pass.create(newRequest(before.generation,'fixture-denied',memory('fixture: no write'))),
    ()=>pass.exportRecords({members:[member],recordIds:[recordId]}),
    ()=>recoverFinancialFixtureReceipt(archive,selection),
    ()=>readArchivedFinancialFixture(archive,selection),
    ()=>archiveFinancialFixture(archive,original)
  ]) assert.throws(call,{code:'PASS_KEY_UNAVAILABLE'});
  const neverCreated=join(root,'not-created');
  assert.throws(()=>initPass({...opts,directory:neverCreated},{members:[member]}),{code:'PASS_KEY_UNAVAILABLE'});
  assert.equal(existsSync(neverCreated),false);
  assert.deepEqual(readdirSync(directory).sort(),files);
  files.forEach((file,i)=>assert.deepEqual(readFileSync(join(directory,file)),snapshots[i]));
  assert.deepEqual(readFileSync(archiveFile),archiveSnapshot);
  assert.deepEqual(supplied,originalKey,'caller-owned key must not be wiped by the core');

  unlocked=true;
  assert.deepEqual(pass.verify(),before);
  assert.deepEqual(pass.read(read(recordId)),current);
  assert.deepEqual(pass.receipt({operationId:'fixture-created'}),receipt);
  assert.equal(pass.receipt({operationId:'fixture-denied'}),null);
  assert.deepEqual(recoverFinancialFixtureReceipt(archive,selection),archived);
  assert.deepEqual(readArchivedFinancialFixture(archive,selection),original);

  const restoredDir=join(root,'restored-vault'), restoredArchiveDir=join(root,'restored-archive');
  // Restore into explicitly private destinations instead of relying on
  // cpSync's destination-directory mode or the process umask.
  for (const [source,destination] of [[directory,restoredDir],[archiveDir,restoredArchiveDir]]) {
    mkdirSync(destination,{mode:0o700});
    cpSync(source,destination,{recursive:true,preserveTimestamps:true});
    assert.equal(statSync(destination).mode&0o777,0o700);
    for(const file of readdirSync(destination)) assert.equal(statSync(join(destination,file)).mode&0o777,0o600);
  }
  const restoredProvider=()=>Buffer.from(originalKey);
  const restored={...opts,directory:restoredDir,keyProvider:restoredProvider};
  unlocked=false;
  assert.throws(()=>pass.verify(),{code:'PASS_KEY_UNAVAILABLE'});
  assert.throws(()=>openPass({...restored,keyProvider:()=>randomBytes(32)}),{code:'PASS_INTEGRITY'});
  const recovered=openPass(restored);
  assert.deepEqual(recovered.read(read(recordId)),current);
  assert.deepEqual(recovered.receipt({operationId:'fixture-created'}),receipt);
  assert.deepEqual(readArchivedFinancialFixture({...restored,directory:restoredArchiveDir},selection),original);
  // This is intentional portable backup with independently supplied authority,
  // not global revocation, OS authentication or deletion of other copies.
});
