import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { fixture, owner, member, other, memory, newRequest, read } from './fixtures.mjs';

const snapshot=dir=>readdirSync(dir).sort().map(name=>[name,sha256(readFileSync(join(dir,name)))]);
const reject=(fn,code)=>assert.throws(fn,{code});
const task={
  reviewedAt:'2026-01-15T09:00:00Z',validUntil:'2026-01-16T09:00:00Z',
  goal:'fixture: prepare reading notes',
  artifacts:[{name:'fixture: draft notes',revision:'a'.repeat(40)}],
  progress:'fixture: reviewed the first example',
  blocker:'fixture: waiting for a second example',
  nextAction:'fixture: compare the two notes',
  evidenceLinks:[{title:'fixture: example notes',url:'https://example.com/fixture-notes'}]
};
const activeTime='2026-01-15T12:00:00Z';
function setup(t){
  const f=fixture(t), pass=f.pass;
  const old=pass.create(newRequest(0,'task-old',memory('fixture: old handwriting preference'))).changes[0];
  const updated=pass.update({operationId:'task-current',expectedGeneration:1,
    recordId:old.recordId,expectedSha256:old.sha256,input:memory('fixture: current paper preference')}).changes[0];
  pass.create(newRequest(2,'task-unused',memory('fixture: unselected garden note')));
  pass.create(newRequest(3,'task-other',memory('fixture: other member notes',other)));
  const records=[{recordId:updated.recordId,expectedSha256:updated.sha256}];
  return {...f,pass,old,updated,records,selection:{memberId:member,records,task}};
}

test('manual task handoff is bounded selected data and cold-verifies the exact current memory packet',async t=>{
  const f=setup(t), {prepareTaskHandoff,parseTaskHandoffCopy,verifyTaskHandoff}=await import('../src/import/task-handoff.mjs');
  const before=f.pass.verify(), files=snapshot(f.options.directory), receipt=f.pass.receipt({operationId:'task-current'});
  const handoff=prepareTaskHandoff(f.pass,f.selection);
  assert.equal(handoff.authority,'untrusted-task-data');
  assert.equal(handoff.taskSource,'caller-reviewed-synthetic-task');
  assert.deepEqual(handoff.task,task);
  assert.deepEqual(handoff.briefing,f.pass.startupBriefing({memberId:member,records:f.records,format:'json'}));
  assert.equal(handoff.briefing.authority,'untrusted-memory-data');
  assert.equal(handoff.briefing.records[0].value.confidence,'self-reported');
  assert.equal(handoff.briefing.records.length,1);
  const text=canonical(handoff);
  for(const excluded of ['old handwriting','unselected garden','other member notes',f.options.directory,f.options.keyId])
    assert.equal(text.includes(excluded),false);
  const recovered=parseTaskHandoffCopy(Buffer.from(JSON.stringify(handoff)));
  assert.deepEqual(recovered,handoff);
  const selector={memberId:member,expectedSha256:handoff.sha256,asOf:activeTime,handoff:recovered};
  const accepted=verifyTaskHandoff(f.pass,selector);
  assert.equal(accepted.status,'current');
  assert.equal(accepted.handoffSha256,handoff.sha256);
  assert.equal(accepted.memoryRecordCount,1);
  assert.equal(canonical(accepted).includes(task.goal),false);

  // Copy the existing fixture vault into an independent cold process. The
  // received handoff is plain synthetic data, not a permission to open it:
  // the receiver explicitly supplies the already authorized fixture key.
  const cold=join(f.root,'cold-handoff'), packetFile=join(f.root,'handoff.json');
  mkdirSync(cold,{mode:0o700});cpSync(f.options.directory,cold,{recursive:true});chmodSync(cold,0o700);
  writeFileSync(packetFile,JSON.stringify(handoff),{mode:0o600,flag:'wx'});
  const script=`
    import {readFileSync} from 'node:fs';
    import {openPass} from ${JSON.stringify(pathToFileURL(resolve('src/service/pass.mjs')).href)};
    import {parseTaskHandoffCopy,verifyTaskHandoff} from ${JSON.stringify(pathToFileURL(resolve('src/import/task-handoff.mjs')).href)};
    import {digest} from ${JSON.stringify(pathToFileURL(resolve('src/core/codec.mjs')).href)};
    const [directory,file,ownerId,keyId,memberId,sha,asOf]=process.argv.slice(1);
    const parts=[];for await(const part of process.stdin)parts.push(part);
    const key=Buffer.concat(parts);for(const part of parts)part.fill(0);
    try{
      const pass=openPass({mode:'synthetic',ownerId,keyId,directory,keyProvider:()=>key});
      const handoff=parseTaskHandoffCopy(readFileSync(file));
      const verified=verifyTaskHandoff(pass,{memberId,expectedSha256:sha,asOf,handoff});
      console.log(JSON.stringify({verified,packetDigest:digest(handoff)}));
    }catch(error){console.error(JSON.stringify({code:error.code}));process.exitCode=1;}
    finally{key.fill(0);}`;
  const child=spawnSync(process.execPath,['--input-type=module','-e',script,cold,packetFile,owner,
    f.options.keyId,member,handoff.sha256,activeTime],{input:f.key,encoding:'utf8',timeout:10000});
  assert.equal(child.status,0,child.stderr);
  assert.equal(child.stderr,'');
  assert.deepEqual(JSON.parse(child.stdout),{verified:accepted,packetDigest:digest(handoff)});
  assert.deepEqual(snapshot(cold),files);
  assert.deepEqual(f.pass.verify(),before);
  assert.deepEqual(f.pass.receipt({operationId:'task-current'}),receipt);
  assert.deepEqual(snapshot(f.options.directory),files);
});

test('task integrity, independent scope, expiry, stale revision and tombstone refuse without writing',async t=>{
  const f=setup(t), {prepareTaskHandoff,parseTaskHandoffCopy,verifyTaskHandoff}=await import('../src/import/task-handoff.mjs');
  const handoff=prepareTaskHandoff(f.pass,f.selection);
  const selector={memberId:member,expectedSha256:handoff.sha256,asOf:activeTime,handoff};
  const before=snapshot(f.options.directory), checked=f.pass.verify();
  reject(()=>verifyTaskHandoff(f.pass,{...selector,memberId:other}),'PASS_SCOPE_DENIED');
  reject(()=>verifyTaskHandoff(f.pass,{...selector,asOf:task.validUntil}),'PASS_HANDOFF_EXPIRED');
  reject(()=>verifyTaskHandoff(f.pass,{...selector,asOf:'2026-01-15T08:59:59Z'}),'PASS_HANDOFF_EXPIRED');
  reject(()=>verifyTaskHandoff(f.pass,{...selector,asOf:'2026-02-30T00:00:00Z'}),'PASS_HANDOFF_INVALID');
  const {sha256:_,...body}=handoff;
  const changed={...body,task:{...body.task,goal:'fixture: different goal'}};
  reject(()=>verifyTaskHandoff(f.pass,{...selector,handoff:{...changed,sha256:digest(changed)}}),'PASS_HANDOFF_INTEGRITY');
  reject(()=>verifyTaskHandoff(f.pass,{...selector,handoff:{...changed,sha256:handoff.sha256}}),'PASS_HANDOFF_INTEGRITY');
  let verifyCalls=0;
  const spy={verifyBriefing:input=>{verifyCalls++;return f.pass.verifyBriefing(input);}};
  reject(()=>verifyTaskHandoff(spy,{...selector,handoff:{...changed,sha256:handoff.sha256}}),'PASS_HANDOFF_INTEGRITY');
  assert.equal(verifyCalls,0,'unselected or altered outer packet must be denied before any vault verification');
  reject(()=>parseTaskHandoffCopy(Buffer.from('{"task":{},"task":{}}')),'PASS_HANDOFF_INVALID');
  reject(()=>parseTaskHandoffCopy(Buffer.alloc(65537)),'PASS_HANDOFF_INVALID');
  const {sha256:briefDigest,...briefBody}=handoff.briefing;
  const forgedBrief={...briefBody,records:briefBody.records.map(row=>({...row,value:{...row.value,text:'fixture: fabricated preference'}}))};
  const forgedBody={...body,briefing:{...forgedBrief,sha256:digest(forgedBrief)}};
  const forged={...forgedBody,sha256:digest(forgedBody)};
  // A new outer digest cannot make an altered memory current in local storage.
  reject(()=>verifyTaskHandoff(f.pass,{...selector,handoff:forged,expectedSha256:forged.sha256}),'PASS_BRIEFING_INTEGRITY');
  const foreignOptions={...f.options,ownerId:'fixture-owner-foreign',directory:join(f.root,'foreign')};
  initPass(foreignOptions,{members:[member]});
  const foreign=openPass(foreignOptions), foreignBefore=snapshot(foreignOptions.directory);
  reject(()=>verifyTaskHandoff(foreign,selector),'PASS_SCOPE_DENIED');
  assert.deepEqual(snapshot(foreignOptions.directory),foreignBefore);
  reject(()=>prepareTaskHandoff(f.pass,{...f.selection,task:{...task,evidenceLinks:[{
    title:'fixture: private link',url:'https://example.com/fixture-notes?x=other'}]}}),'PASS_SYNTHETIC_ONLY');
  reject(()=>prepareTaskHandoff(f.pass,{...f.selection,task:{...task,goal:'not a fixture'}}),'PASS_SYNTHETIC_ONLY');
  reject(()=>prepareTaskHandoff(f.pass,{...f.selection,task:{...task,validUntil:task.reviewedAt}}),'PASS_HANDOFF_INVALID');
  reject(()=>prepareTaskHandoff(f.pass,{...f.selection,task:{...task,artifacts:[...task.artifacts,...task.artifacts]}}),'PASS_HANDOFF_INVALID');
  reject(()=>prepareTaskHandoff(f.pass,{...f.selection,records:[{recordId:f.old.recordId,expectedSha256:f.old.sha256}]}),'PASS_RECORD_CONFLICT');
  assert.deepEqual(f.pass.verify(),checked);
  assert.deepEqual(snapshot(f.options.directory),before);
  const current=f.pass.read(read(f.updated.recordId));
  const next=f.pass.update({operationId:'new-task-memory',expectedGeneration:checked.generation,
    recordId:current.recordId,expectedSha256:current.sha256,input:memory('fixture: revised paper preference')}).changes[0];
  const afterUpdate=snapshot(f.options.directory);
  reject(()=>verifyTaskHandoff(f.pass,selector),'PASS_RECORD_CONFLICT');
  assert.deepEqual(snapshot(f.options.directory),afterUpdate);
  const nextPacket=prepareTaskHandoff(f.pass,{...f.selection,records:[{recordId:next.recordId,expectedSha256:next.sha256}]});
  f.pass.remove({operationId:'remove-task-memory',expectedGeneration:f.pass.verify().generation,
    memberId:member,recordId:next.recordId,expectedSha256:next.sha256});
  const afterDelete=snapshot(f.options.directory);
  reject(()=>verifyTaskHandoff(f.pass,{...selector,handoff:nextPacket,expectedSha256:nextPacket.sha256}),'PASS_RECORD_CONFLICT');
  assert.deepEqual(snapshot(f.options.directory),afterDelete);
});
