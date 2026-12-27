import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { persistProtectedFixtureEnvelope, readProtectedFixtureEnvelope } from '../src/security/protected-fixture-key-file.mjs';
import { prepareConversationExtraction, previewConversationExtraction } from '../src/import/conversation.mjs';
import { retainConversationFixture, recoverConversationFixtureReceipt, selectRetainedConversationFixture, readRetainedConversationFixture } from '../src/import/conversation-fixture-retention.mjs';
import { owner, member, other, workspace, read } from './fixtures.mjs';

const source=()=>JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json',import.meta.url),'utf8'));
const rejects=(fn,code)=>assert.throws(fn,{code});
const snapshot=dir=>readdirSync(dir).sort().map(name=>({name,sha256:sha256(readFileSync(join(dir,name)))}));

function setup(t) {
  const root=workspace(t), binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-conversation-retained'};
  const material=randomBytes(32), envelope=createProtectedFixtureEnvelope(binding,material);
  const keyDirectory=join(root,'key'), keyOptions={...binding,directory:keyDirectory};
  mkdirSync(keyDirectory,{mode:0o700});
  const keySelection={envelopeSha256:sha256(envelope),byteLength:envelope.length};
  persistProtectedFixtureEnvelope(keyOptions,keySelection,envelope,material);
  const session=createProtectedFixtureSession(binding,readProtectedFixtureEnvelope(keyOptions,keySelection,material));
  session.unlock(material);t.after(()=>{session.lock();material.fill(0);});
  const input=source(), scope={mode:'synthetic',ownerId:owner,members:input.members};
  const common={...binding,keyProvider:session.keyProvider};
  const archive={...common,members:scope.members,directory:join(root,'conversation')};
  const vault={...common,directory:join(root,'records')};
  const archiveSha256=digest(input.archive), allIds=input.archive.messages.map(m=>m.messageId);
  const save={operation:'archive-conversation',archiveSha256,messageIds:allIds};
  const selected={operation:'select-extraction',archiveSha256,messageIds:input.selectedMessageIds};
  const full={operation:'read-full',archiveSha256,messageIds:allIds};
  const receipt={operation:'recover-receipt',archiveSha256};
  return {root,binding,material,keyOptions,keySelection,session,input,scope,archive,vault,save,selected,full,receipt};
}

test('selected retention is independent of memory; cold reuse preserves the existing extraction evidence',t=>{
  const f=setup(t), original=f.input.archive;
  // Even a valid selection of some messages may not authorize retention of an
  // entire original normalized archive. The caller must select all or supply a
  // distinct, deliberately smaller archive.
  rejects(()=>retainConversationFixture(f.archive,{...f.save,messageIds:f.input.selectedMessageIds},original),
    'PASS_SELECTION_REQUIRED');
  rejects(()=>retainConversationFixture(f.archive,{...f.save,archiveSha256:'0'.repeat(64)},original),
    'PASS_CONVERSATION_ARCHIVE_CONFLICT');
  assert.equal(existsSync(f.archive.directory),false);
  const receipt=retainConversationFixture(f.archive,f.save,original);
  assert.deepEqual(receipt,{schemaVersion:'fundlix-pass-retained-conversation-fixture@1',status:'archived',
    mode:'synthetic',ownerId:owner,members:[...f.scope.members].sort(),archiveSha256:f.save.archiveSha256,
    source:original.source,messageCount:original.messages.length});
  const initial=snapshot(f.archive.directory);
  assert.deepEqual(initial.map(x=>x.name),['generation-000000.sealed']);
  const sealed=readFileSync(join(f.archive.directory,initial[0].name));
  assert.equal(sealed.includes(Buffer.from(canonical(original))),false);
  for(const m of original.messages)assert.equal(sealed.includes(m.text),false);
  assert.deepEqual(retainConversationFixture(f.archive,f.save,original),receipt);
  assert.deepEqual(recoverConversationFixtureReceipt(f.archive,f.receipt),receipt);
  assert.equal(JSON.stringify(receipt).includes(original.messages[0].text),false);
  const packet=selectRetainedConversationFixture(f.archive,f.selected);
  const expected=prepareConversationExtraction(f.scope,original,f.input.selectedMessageIds);
  assert.deepEqual(packet,expected);
  assert.equal(packet.authority,'untrusted-transcript');
  assert.deepEqual(packet.messages,original.messages.slice(0,2));
  assert.doesNotMatch(canonical(packet),/unrelated imaginary board game|fixture-message-unselected/u);
  assert.deepEqual(selectRetainedConversationFixture(f.archive,{...f.selected,messageIds:[f.input.selectedMessageIds[0]]}),
    prepareConversationExtraction(f.scope,original,[f.input.selectedMessageIds[0]]));
  rejects(()=>readRetainedConversationFixture(f.archive,{...f.full,messageIds:f.input.selectedMessageIds}),'PASS_SELECTION_REQUIRED');
  rejects(()=>readRetainedConversationFixture(f.archive,f.selected),'PASS_SELECTION_REQUIRED');
  assert.deepEqual(readRetainedConversationFixture(f.archive,f.full),original);
  assert.deepEqual(snapshot(f.archive.directory),initial);

  // No archive path or contents participate in ordinary memory state.
  initPass(f.vault,{members:f.scope.members});const pass=openPass(f.vault);
  assert.deepEqual(pass.list({members:f.scope.members,kind:null,includeDeleted:false}),[]);
  const recovered=readRetainedConversationFixture(f.archive,f.full);
  const prior=previewConversationExtraction(f.scope,recovered,f.input.selectedMessageIds,f.input.extraction,[]);
  const r=pass.commitExtraction({...f.input,archive:recovered,operationId:'retained-preview',
    expectedGeneration:0,previewSha256:prior.sha256,selectedCandidateIds:['fixture-candidate-tea']});
  const record=pass.read(read(r.changes[0].recordId));
  assert.equal(record.provenance.evidenceSha256,digest(prior.rows[0].evidence));
  assert.equal(record.value.confidence,'unverified');
  const bundle=pass.exportRecords({members:[member],recordIds:[record.recordId]});
  for(const output of [bundle,pass.list({members:[member],kind:null,includeDeleted:false})])
    assert.doesNotMatch(canonical(output),/unrelated imaginary board game|fixture-message-first|Yesterday I switched|packetSha256/u);
  rejects(()=>pass.startupBriefing({memberId:member,records:[{recordId:record.recordId,
    expectedSha256:record.sha256}],format:'json'}),'PASS_BRIEFING_INELIGIBLE');
  const reviewed=pass.reviewMemory({recordId:record.recordId,memberId:member,expectedSha256:record.sha256,
    expectedGeneration:1,operationId:'retained-review',confirmation:'self-reported'});
  const briefing=pass.startupBriefing({memberId:member,records:[{recordId:record.recordId,
    expectedSha256:reviewed.changes[0].sha256}],format:'json'});
  assert.equal(briefing.records[0].value.text,record.value.text);
  assert.equal(briefing.records[0].value.confidence,'self-reported');
  assert.doesNotMatch(canonical(briefing),/unrelated imaginary board game|fixture-message-first|Yesterday I switched|packetSha256/u);
  assert.deepEqual(snapshot(f.archive.directory),initial);

  // Independent cold process reads only retained encrypted archive and saved
  // protected key envelope, with the exact original selector and fixture key.
  const coldArchive=join(f.root,'cold-conversation'), coldKey=join(f.root,'cold-key');
  for(const [a,b] of [[f.archive.directory,coldArchive],[f.keyOptions.directory,coldKey]]){
    mkdirSync(b,{mode:0o700});cpSync(a,b,{recursive:true});chmodSync(b,0o700);
    for(const name of readdirSync(b))chmodSync(join(b,name),0o600);
  }
  f.session.lock();
  const script=`
    import {readProtectedFixtureEnvelope} from ${JSON.stringify(pathToFileURL(resolve('src/security/protected-fixture-key-file.mjs')).href)};
    import {createProtectedFixtureSession} from ${JSON.stringify(pathToFileURL(resolve('src/security/protected-fixture-provider.mjs')).href)};
    import {recoverConversationFixtureReceipt, selectRetainedConversationFixture, readRetainedConversationFixture} from ${JSON.stringify(pathToFileURL(resolve('src/import/conversation-fixture-retention.mjs')).href)};
    const [rawBinding,archiveDir,keyDir,rawMembers,rawKeySelector,rawSelected,rawFull,rawReceipt]=process.argv.slice(1);
    const binding=JSON.parse(rawBinding),members=JSON.parse(rawMembers),keySelection=JSON.parse(rawKeySelector);
    const chunks=[];for await(const part of process.stdin)chunks.push(part);
    const material=Buffer.concat(chunks);for(const part of chunks)part.fill(0);
    let session;
    try{
      const encrypted=readProtectedFixtureEnvelope({...binding,directory:keyDir},keySelection,material);
      session=createProtectedFixtureSession(binding,encrypted);session.unlock(material);
      const options={...binding,members,directory:archiveDir,keyProvider:session.keyProvider};
      console.log(JSON.stringify({receipt:recoverConversationFixtureReceipt(options,JSON.parse(rawReceipt)),
        packet:selectRetainedConversationFixture(options,JSON.parse(rawSelected)),
        archive:readRetainedConversationFixture(options,JSON.parse(rawFull))}));
    }catch(error){console.error(JSON.stringify({code:error.code}));process.exitCode=1;}
    finally{material.fill(0);session?.lock();}`;
  const child=material=>spawnSync(process.execPath,['--input-type=module','-e',script,JSON.stringify(f.binding),
    coldArchive,coldKey,JSON.stringify(f.scope.members),JSON.stringify(f.keySelection),JSON.stringify(f.selected),
    JSON.stringify(f.full),JSON.stringify(f.receipt)],{input:material,encoding:'utf8',timeout:10000});
  const wrong=randomBytes(32), denied=child(wrong);wrong.fill(0);
  assert.equal(denied.status,1);assert.equal(denied.stdout,'');
  assert.deepEqual(JSON.parse(denied.stderr),{code:'PASS_INTEGRITY'});
  const cold=child(f.material);assert.equal(cold.status,0,cold.stderr);
  assert.deepEqual(JSON.parse(cold.stdout),{receipt,packet,archive:original});
  assert.deepEqual(snapshot(coldArchive),initial);
  assert.deepEqual(snapshot(f.archive.directory),initial);
});

test('scope, wrong key, different archive, corrupt and missing history deny without storage changes',t=>{
  const f=setup(t);
  const original=f.input.archive;
  const initial=retainConversationFixture(f.archive,f.save,original);
  const before=snapshot(f.archive.directory);
  rejects(()=>selectRetainedConversationFixture({...f.archive,members:[other]},f.selected),'PASS_SCOPE_DENIED');
  rejects(()=>readRetainedConversationFixture({...f.archive,ownerId:'fixture-owner-foreign'},f.full),'PASS_SCOPE_DENIED');
  rejects(()=>recoverConversationFixtureReceipt({...f.archive,keyId:'fixture-key-cli'},f.receipt),'PASS_KEY_REQUIRED');
  rejects(()=>selectRetainedConversationFixture(f.archive,{...f.selected,messageIds:['fixture-message-none']}),'PASS_SELECTION_REQUIRED');
  rejects(()=>selectRetainedConversationFixture(f.archive,{...f.selected,messageIds:[]}),'PASS_SELECTION_REQUIRED');
  rejects(()=>selectRetainedConversationFixture(f.archive,{...f.selected,archiveSha256:'0'.repeat(64)}),
    'PASS_CONVERSATION_ARCHIVE_CONFLICT');
  const altered=structuredClone(original);altered.messages[0].text='fixture: different statement';
  rejects(()=>retainConversationFixture(f.archive,{...f.save,archiveSha256:digest(altered)},altered),'PASS_CONVERSATION_ARCHIVE_CONFLICT');
  const wrong=randomBytes(32);
  try{rejects(()=>readRetainedConversationFixture({...f.archive,keyProvider:()=>wrong},f.full),'PASS_INTEGRITY');}
  finally{wrong.fill(0);}
  f.session.lock();rejects(()=>readRetainedConversationFixture(f.archive,f.full),'PASS_KEY_UNAVAILABLE');
  f.session.unlock(f.material);
  assert.deepEqual(snapshot(f.archive.directory),before);
  function copy(name){
    const directory=join(f.root,name);mkdirSync(directory,{mode:0o700});
    cpSync(f.archive.directory,directory,{recursive:true});chmodSync(directory,0o700);
    const file=join(directory,before[0].name);chmodSync(file,0o600);
    return {...f.archive,directory,file};
  }
  const corrupt=copy('corrupt-copy'), data=JSON.parse(readFileSync(corrupt.file));
  const tag=Buffer.from(data.tag,'base64');tag[0]^=1;data.tag=tag.toString('base64');
  writeFileSync(corrupt.file,canonical(data)+'\n');
  const corrupted=snapshot(corrupt.directory);
  const {file:_,...corruptOptions}=corrupt;
  rejects(()=>selectRetainedConversationFixture(corruptOptions,f.selected),'PASS_INTEGRITY');
  rejects(()=>retainConversationFixture(corruptOptions,f.save,original),'PASS_INTEGRITY');
  assert.deepEqual(snapshot(corrupt.directory),corrupted);
  const missing=copy('missing-copy'), {file:missingFile,...missingOptions}=missing;
  unlinkSync(missingFile);
  rejects(()=>recoverConversationFixtureReceipt(missingOptions,f.receipt),'PASS_VAULT_INCOMPLETE');
  rejects(()=>retainConversationFixture(missingOptions,f.save,original),'PASS_VAULT_INCOMPLETE');
  assert.deepEqual(readdirSync(missing.directory),[]);
  assert.deepEqual(recoverConversationFixtureReceipt(f.archive,f.receipt),initial);
});
