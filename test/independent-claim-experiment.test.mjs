import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {digest,sha256} from '../src/core/codec.mjs';
import {initPass,openPass} from '../src/service/pass.mjs';
import {prepareConversationExtraction,previewConversationExtraction} from '../src/import/conversation.mjs';
const owner='fixture-owner-demo',member='fixture-member-main',mode='synthetic',scope={ownerId:owner,members:[member],mode};
const snapshot=d=>Object.fromEntries(readdirSync(d).sort().map(n=>[n,sha256(readFileSync(join(d,n)))]));
const source=()=>JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json',import.meta.url)));
const firstId='fixture-candidate-tea',secondId='fixture-candidate-notebook';
function requests(){
  const input=source();
  input.archive.messages.push({conversationId:'fixture-conversation-notebook',messageId:'fixture-message-notebook',role:'user',sentAt:'2026-01-31T01:00:00Z',text:'fixture: I prefer blue notebooks.'});
  input.selectedMessageIds.push('fixture-message-notebook');
  input.extraction.packetSha256=prepareConversationExtraction(scope,input.archive,input.selectedMessageIds).sha256;
  const first=input.extraction.proposals[0],second={...first,candidateId:secondId,text:'fixture: prefers blue notebooks',evidenceMessageId:'fixture-message-notebook',timeReference:'absolute'};
  const req=proposals=>({...input,extraction:{...input.extraction,proposals}});
  return {req,first,second};
}
function fixture(t){
  const base=mkdtempSync(resolve('test-output','independent-claim-'));t.after(()=>rmSync(base,{recursive:true,force:true}));
  const directory=join(base,'vault'),opts={directory,mode,ownerId:owner,keyId:'fixture-key-probe',keyProvider:()=>Buffer.alloc(32,12)};
  initPass(opts,{members:[member]});const p=openPass(opts);
  const preview=i=>previewConversationExtraction(scope,i.archive,i.selectedMessageIds,i.extraction,p.list({members:[member],kind:'memory',includeDeleted:false}));
  function request(i,op,ids,independent=false){
    const q=preview(i),base={...i,operationId:op,expectedGeneration:p.verify().generation,previewSha256:q.sha256,selectedCandidateIds:ids};
    return independent?{...base,independentDecisions:q.rows.filter(row=>ids.includes(row.candidateId)&&row.status==='comparison-required').map(row=>({candidateId:row.candidateId,rowSha256:digest(row),decision:'keep-separate'}))}:base;
  }
  const read=id=>p.read({memberId:member,recordId:id,revision:null});
  const confirm=(r,op)=>p.reviewMemory({operationId:op,expectedGeneration:p.verify().generation,recordId:r.recordId,memberId:member,expectedSha256:r.sha256,confirmation:'self-reported'});
  const select=records=>({memberId:member,records:records.map(r=>({recordId:r.recordId,expectedSha256:r.sha256})),format:'json'});
  function reject(fn,expected,op){const before=snapshot(directory);assert.throws(fn,expected&&{code:expected});assert.deepEqual(snapshot(directory),before);if(op)assert.equal(p.receipt({operationId:op}),null);}
  return {directory,opts,p,preview,request,read,confirm,select,reject};
}
test('explicit exact row decisions preserve two independent claims in one receipt; separate reviews still required for cold startup briefing',t=>{
  const f=fixture(t),{req,first,second}=requests(),input=req([first,second]),q=f.preview(input);
  const defaultRequest=f.request(input,'default',[firstId,secondId]);
  f.reject(()=>f.p.commitExtraction(defaultRequest),'PASS_EXTRACTION_CONFLICT','default');
  const selection=f.request(input,'both-separate',[firstId,secondId],true);
  assert.equal(selection.independentDecisions.length,2);
  const receipt=f.p.commitIndependentExtraction(selection);assert.equal(receipt.generation,1);assert.equal(receipt.changes.length,2);
  assert.deepEqual(f.p.receipt({operationId:selection.operationId}),receipt);
  const records=receipt.changes.map(r=>f.read(r.recordId));
  assert.deepEqual(new Set(records.map(r=>r.value.text)),new Set([first.text,second.text]));
  for(const r of records){
    const row=q.rows.find(x=>x.text===r.value.text);
    assert.equal(r.value.confidence,'unverified');assert.equal(r.provenance.evidenceSha256,digest(row.evidence));
  }
  f.reject(()=>f.p.startupBriefing(f.select(records)),'PASS_BRIEFING_INELIGIBLE');
  for(const [i,r] of records.entries())f.confirm(r,'review-'+i);
  const current=records.map(r=>f.read(r.recordId)),brief=f.p.startupBriefing(f.select(current));
  assert.equal(brief.records.length,2);assert.ok(brief.records.every(r=>r.value.confidence==='self-reported'));
  const before=snapshot(f.directory);assert.deepEqual(f.p.commitIndependentExtraction(selection),receipt);assert.deepEqual(snapshot(f.directory),before);
  f.reject(()=>f.p.commitIndependentExtraction({...selection,independentDecisions:selection.independentDecisions.map((d,i)=>i===0?{...d,rowSha256:'a'.repeat(64)}:d)}),'PASS_OPERATION_CONFLICT');
  const cold=spawnSync(process.execPath,['--input-type=module','-e',`import {openPass} from './src/service/pass.mjs';const p=openPass({directory:process.argv[1],mode:'synthetic',ownerId:'fixture-owner-demo',keyId:'fixture-key-probe',keyProvider:()=>Buffer.alloc(32,12)});console.log(JSON.stringify({brief:p.startupBriefing(JSON.parse(process.argv[2])),receipt:p.receipt({operationId:'both-separate'})}));`,f.directory,JSON.stringify(f.select(current))],{encoding:'utf8',timeout:10000});
  assert.equal(cold.status,0,cold.stderr);assert.deepEqual(JSON.parse(cold.stdout),{brief,receipt});assert.deepEqual(snapshot(f.directory),before);
  console.log(JSON.stringify({defaultStillRefuses:true,oneAtomicReceiptTwoIndependentRecords:true,sourceDigestsPreserved:true,unverifiedBeforeReview:true,coldBriefingBoth:true,exactReplayNoWrite:true}));
});
test('missing or incorrect acknowledgement, duplicate proposal, same original evidence, foreign scope and stale CAS fail without writing',t=>{
  const f=fixture(t),{req,first,second}=requests(),input=req([first,second]),base=f.request(input,'bad',[firstId,secondId],true);
  for(const bad of [
    {...base,independentDecisions:base.independentDecisions.slice(0,1)},
    {...base,independentDecisions:[{...base.independentDecisions[0],rowSha256:'a'.repeat(64)},base.independentDecisions[1]]},
    {...base,independentDecisions:[{...base.independentDecisions[0],decision:'merge'},base.independentDecisions[1]]},
    {...base,selectedCandidateIds:[firstId]},
    {...base,independentDecisions:[base.independentDecisions[0],base.independentDecisions[0]]},
    {...base,independentDecisions:[{...base.independentDecisions[0],candidateId:'fixture-candidate-unselected'},base.independentDecisions[1]]},
    {...base,independentDecisions:[]}
  ])f.reject(()=>f.p.commitIndependentExtraction(bad),'PASS_EXTRACTION_COMPARISON_REQUIRED','bad');
  f.reject(()=>f.p.commitIndependentExtraction({...base,expectedGeneration:1}),'PASS_GENERATION_CONFLICT','bad');
  f.reject(()=>f.p.commitIndependentExtraction({...base,previewSha256:'b'.repeat(64)}),'PASS_PREVIEW_CHANGED','bad');
  f.reject(()=>f.p.commitIndependentExtraction({...base,archive:{...base.archive,ownerId:'fixture-owner-foreign'}}),'PASS_SCOPE_DENIED','bad');
  f.reject(()=>f.p.commitIndependentExtraction({...base,members:['fixture-member-foreign']}),'PASS_SCOPE_DENIED','bad');
  const duplicate=req([first,{...second,text:first.text}]),duplicateRequest=f.request(duplicate,'duplicate',[firstId,secondId],true);
  f.reject(()=>f.p.commitIndependentExtraction(duplicateRequest),'PASS_EXTRACTION_CONFLICT','duplicate');
  // Two conflicting interpretations from the same exact selected original
  // message must not be made independent by the new decision.
  const sameSource=req([first,{...second,evidenceMessageId:first.evidenceMessageId}]),sameRequest=f.request(sameSource,'same-source',[firstId,secondId],true);
  f.reject(()=>f.p.commitIndependentExtraction(sameRequest),'PASS_EXTRACTION_CONFLICT','same-source');
  const inferred=req([first,{...second,assertion:'inferred'}]),inferredRequest=f.request(inferred,'inferred',[firstId,secondId],true);
  f.reject(()=>f.p.commitIndependentExtraction(inferredRequest),'PASS_EXTRACTION_REVIEW_REQUIRED','inferred');
  const assistant=req([first,{...second,evidenceMessageId:'fixture-message-reply'}]),assistantRequest=f.request(assistant,'assistant',[firstId,secondId],true);
  f.reject(()=>f.p.commitIndependentExtraction(assistantRequest),'PASS_EXTRACTION_REVIEW_REQUIRED','assistant');
  assert.equal(f.p.verify().generation,0);
  console.log(JSON.stringify({missingOrWrongReviewRefused:true,unselectedRowRejected:true,duplicateNoPartial:true,sameEvidenceChangedClaimRejected:true,foreignScopeRefused:true,staleCASRefused:true,untrustedEvidenceRefused:true}));
});
test('sequential explicit decision keeps original confirmed record; stale comparison and exact rollback do not overwrite or resurrect',t=>{
  const f=fixture(t),{req,first,second}=requests(),firstOnly=req([first]),secondOnly=req([second]);
  const original=f.p.commitExtraction(f.request(firstOnly,'first',[firstId]));const firstRecord=f.read(original.changes[0].recordId);f.confirm(firstRecord,'first-confirm');
  const beforeSecond=f.read(firstRecord.recordId),decision=f.request(secondOnly,'second',[secondId],true);
  assert.equal(decision.independentDecisions.length,1);
  // Same message/new text is not independent even with explicit keep decision.
  const sameSource=req([{...second,evidenceMessageId:first.evidenceMessageId}]),sameRequest=f.request(sameSource,'same-source-later',[secondId],true);
  f.reject(()=>f.p.commitIndependentExtraction(sameRequest),'PASS_EXTRACTION_CONFLICT','same-source-later');
  // Change the existing record after displaying the comparison.
  const changed=f.p.update({operationId:'update-first',expectedGeneration:f.p.verify().generation,recordId:beforeSecond.recordId,expectedSha256:beforeSecond.sha256,input:{kind:'memory',memberId:member,provenance:beforeSecond.provenance,value:{...beforeSecond.value,text:'fixture: prefers dewdrop tea in winter'}}});
  f.reject(()=>f.p.commitIndependentExtraction({...decision,expectedGeneration:changed.generation}),'PASS_PREVIEW_CHANGED','second');
  const currentFirst=f.read(firstRecord.recordId),fresh=f.request(secondOnly,'second-fresh',[secondId],true),done=f.p.commitIndependentExtraction(fresh);
  const secondRecord=f.read(done.changes[0].recordId);
  assert.equal(secondRecord.value.confidence,'unverified');assert.deepEqual(f.read(firstRecord.recordId),currentFirst);
  const rollback={operationId:'rollback-independent',expectedGeneration:f.p.verify().generation,originalRequest:fresh,recordIds:[secondRecord.recordId]};
  f.reject(()=>f.p.rollbackExtraction(rollback),'PASS_INVALID_OPERATION','rollback-independent');
  const wrong={...rollback,recordIds:[firstRecord.recordId]};f.reject(()=>f.p.rollbackIndependentExtraction(wrong),'PASS_SCOPE_DENIED','rollback-independent');
  const undone=f.p.rollbackIndependentExtraction(rollback);assert.equal(undone.changes[0].status,'deleted');assert.deepEqual(f.read(firstRecord.recordId),currentFirst);
  const after=snapshot(f.directory);assert.deepEqual(f.p.rollbackIndependentExtraction(rollback),undone);assert.deepEqual(f.p.commitIndependentExtraction(fresh),done);assert.deepEqual(snapshot(f.directory),after);
  const replay=f.request(secondOnly,'resurrect',[secondId],true);
  f.reject(()=>f.p.commitIndependentExtraction(replay),'PASS_EXTRACTION_CONFLICT','resurrect');
  assert.equal(f.p.verify().active,1);
  console.log(JSON.stringify({sequentialIndependentReviewWorks:true,staleComparisonRejected:true,oldConfirmedRecordPreserved:true,exactRollbackWorks:true,wrongRecordRollbackRefused:true,tombstoneNotResurrected:true}));
});
