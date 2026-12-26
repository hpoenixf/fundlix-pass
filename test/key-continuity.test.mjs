import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { initPass,openPass } from '../src/service/pass.mjs';
import { workspace,owner,member,memory,newRequest } from './fixtures.mjs';

test('a provider returning a different valid key at append cannot publish an unreadable generation',t=>{
  const directory=join(workspace(t),'vault'), stable=randomBytes(32), wrong=randomBytes(32);
  let misplaced=false, calls=0;
  const keyProvider=()=>misplaced && ++calls===3?wrong:stable;
  const opts={mode:'synthetic',ownerId:owner,keyId:'fixture-key-continuity',keyProvider,directory};
  initPass(opts,{members:[member]});
  const pass=openPass(opts);
  const before=pass.verify(), files=readdirSync(directory).sort();
  const original=files.map(file=>readFileSync(join(directory,file)));
  misplaced=true;
  const request=newRequest(0,'fixture-append',memory());
  // create() validates against generation zero, mutate() reads it again;
  // the third provider call is the exact key selection for the new append.
  const from=Buffer.from, copies=[];
  // Observe only temporary copies of this specifically generated fixture key.
  // The core must wipe its own buffers, not the caller's supplied key.
  const callerKeySnapshot=Buffer.from(wrong);
  Buffer.from=function(value,...args){
    const output=from.call(this,value,...args);
    if(value===wrong || copies.includes(value)) copies.push(output);
    return output;
  };
  let outcome;
  try { pass.create(request); } catch(error) { outcome=error.code; }
  finally { Buffer.from=from; misplaced=false; }
  assert.ok(copies.length>0);
  assert.ok(copies.every(copy=>copy.every(byte=>byte===0)),'temporary copies must be wiped');
  assert.ok(wrong.equals(callerKeySnapshot),'caller key remains untouched');
  assert.equal(calls>=3,true,'fault reached append key selection');
  assert.deepEqual(readdirSync(directory).sort(),files,'must not publish a generation with a different key');
  assert.equal(outcome,'PASS_INTEGRITY');
  files.forEach((file,i)=>assert.deepEqual(readFileSync(join(directory,file)),original[i]));
  assert.deepEqual(openPass(opts).verify(),before);
  assert.equal(openPass(opts).receipt({operationId:request.operationId}),null);
  const committed=pass.create(request);
  assert.deepEqual(openPass(opts).receipt({operationId:request.operationId}),committed);
  // This chain uses the unchanged sealed-generation envelope on both sides.
  for(const file of readdirSync(directory)){
    const envelope=JSON.parse(readFileSync(join(directory,file)));
    assert.equal(envelope.schemaVersion,'fundlix-pass-sealed@1');
    assert.equal(envelope.keyId,opts.keyId);
  }
});

test('provider unavailability during append is prepublication refusal; a later readback failure is recoverable unknown',t=>{
  const directory=join(workspace(t),'vault'), stable=randomBytes(32);
  let failAt=0, calls=0;
  const keyProvider=()=>failAt!==0 && ++calls===failAt?null:stable;
  const opts={mode:'synthetic',ownerId:owner,keyId:'fixture-key-recovery',keyProvider,directory};
  initPass(opts,{members:[member]});
  const pass=openPass(opts), before=pass.verify();
  const initial=readdirSync(directory).sort(), bytes=initial.map(file=>readFileSync(join(directory,file)));
  const request=newRequest(0,'fixture-recover',memory());
  failAt=3;calls=0;
  assert.throws(()=>pass.create(request),{code:'PASS_KEY_UNAVAILABLE'});
  failAt=0;
  assert.deepEqual(readdirSync(directory).sort(),initial);
  initial.forEach((file,i)=>assert.deepEqual(readFileSync(join(directory,file)),bytes[i]));
  assert.deepEqual(openPass(opts).verify(),before);
  assert.equal(openPass(opts).receipt({operationId:request.operationId}),null);

  // The fourth provider access is readback after a correct append. This must
  // stay UNKNOWN, not pretend no write or replay with another operation ID.
  failAt=4;calls=0;
  assert.throws(()=>pass.create(request),{code:'PASS_OUTCOME_UNKNOWN'});
  failAt=0;
  const recovered=openPass(opts), receipt=recovered.receipt({operationId:request.operationId});
  assert.equal(receipt.generation,1);
  assert.equal(recovered.verify().active,1);
  assert.deepEqual(recovered.create(request),receipt);
  assert.equal(recovered.verify().generation,1);
});
