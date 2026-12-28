import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, cpSync, copyFileSync, chmodSync, statSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { canonical, digest } from '../src/core/codec.mjs';
import { initPass,openPass } from '../src/service/pass.mjs';
import { seal } from '../src/security/sealed.mjs';
import { owner,member,ledger,newRequest,read,workspace } from './fixtures.mjs';
import { createProtectedFixtureEnvelope,createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';

const keyId='fixture-key-protected-proof';
const expectCode=(fn,code)=>assert.throws(fn,{code});

test('standard-library protected key fixture locks/rejects and explicitly restores the original vault',t=>{
  const root=workspace(t), directory=join(root,'vault'), protectedFile=join(root,'protected-fixture.json');
  const material=randomBytes(32);
  const binding={mode:'synthetic',ownerId:owner,keyId};
  let session;
  t.after(()=>{session?.lock();material.fill(0);});
  const encrypted=createProtectedFixtureEnvelope(binding,material);
  // The encrypted artifact must not contain either invented secret as raw,
  // base64 or hexadecimal. Neither is written elsewhere by this proof.
  for(const secret of [material]) for(const encoding of [undefined,'base64','hex'])
    assert.equal(encrypted.includes(encoding?Buffer.from(secret.toString(encoding)):secret),false);
  writeFileSync(protectedFile,encrypted,{mode:0o600,flag:'wx'});
  assert.equal(statSync(protectedFile).mode&0o777,0o600);
  session=createProtectedFixtureSession(binding,readFileSync(protectedFile));
  const opts={mode:'synthetic',ownerId:owner,keyId,directory,keyProvider:session.keyProvider};
  expectCode(()=>initPass(opts,{members:[member]}),'PASS_KEY_UNAVAILABLE');
  assert.equal(existsSync(directory),false);
  expectCode(()=>session.unlock(null),'PASS_KEY_UNAVAILABLE');
  expectCode(()=>session.unlock(randomBytes(32)),'PASS_INTEGRITY');
  assert.equal(existsSync(directory),false);
  session.unlock(material);
  const dataKey=session.keyProvider({ownerId:owner,keyId});
  for(const encoding of [undefined,'base64','hex'])
    assert.equal(encrypted.includes(encoding?Buffer.from(dataKey.toString(encoding)):dataKey),false);
  assert.equal(session.keyProvider({ownerId:'fixture-owner-other',keyId}),null);
  assert.equal(session.keyProvider({ownerId:owner,keyId:'fixture-key-other'}),null);
  initPass(opts,{members:[member]});
  const pass=openPass(opts);
  const receipt=pass.create(newRequest(0,'protected-fixture',ledger));
  const record=pass.read(read(receipt.changes[0].recordId)), verification=pass.verify();
  const names=readdirSync(directory).sort(), ciphertexts=names.map(name=>readFileSync(join(directory,name)));
  session.lock();
  assert.equal(dataKey.every(byte=>byte===0),true);
  expectCode(()=>pass.read(read(record.recordId)),'PASS_KEY_UNAVAILABLE');
  expectCode(()=>pass.receipt({operationId:'protected-fixture'}),'PASS_KEY_UNAVAILABLE');
  expectCode(()=>pass.create(newRequest(verification.generation,'denied-fixture',ledger)),'PASS_KEY_UNAVAILABLE');
  expectCode(()=>openPass(opts),'PASS_KEY_UNAVAILABLE');
  expectCode(()=>session.unlock(randomBytes(32)),'PASS_INTEGRITY');
  expectCode(()=>pass.verify(),'PASS_KEY_UNAVAILABLE');
  assert.deepEqual(readdirSync(directory).sort(),names);
  names.forEach((name,i)=>assert.deepEqual(readFileSync(join(directory,name)),ciphertexts[i]));
  assert.deepEqual(readFileSync(protectedFile),encrypted);
  session.unlock(material);
  assert.deepEqual(pass.read(read(record.recordId)),record);
  assert.deepEqual(pass.receipt({operationId:'protected-fixture'}),receipt);
  assert.equal(pass.receipt({operationId:'denied-fixture'}),null);
  assert.deepEqual(pass.verify(),verification);
  // Failed re-unlock must not retain the formerly active session.
  expectCode(()=>session.unlock(randomBytes(32)),'PASS_INTEGRITY');
  expectCode(()=>pass.verify(),'PASS_KEY_UNAVAILABLE');
  session.unlock(material);
  assert.deepEqual(pass.verify(),verification);

  // Wrong domain binding or corrupt package cannot produce an unlocked provider.
  const foreign=createProtectedFixtureSession({...binding,ownerId:'fixture-owner-foreign'},encrypted);
  expectCode(()=>foreign.unlock(material),'PASS_SCOPE_DENIED');
  assert.equal(foreign.keyProvider({ownerId:'fixture-owner-foreign',keyId}),null);
  const wrongId=createProtectedFixtureSession({...binding,keyId:'fixture-key-other-proof'},encrypted);
  expectCode(()=>wrongId.unlock(material),'PASS_SCOPE_DENIED');
  assert.equal(wrongId.keyProvider({ownerId:owner,keyId:'fixture-key-other-proof'}),null);
  const altered=JSON.parse(encrypted);
  const envelope=JSON.parse(Buffer.from(altered.envelope,'base64'));
  const tag=Buffer.from(envelope.tag,'base64');tag[0]^=1;envelope.tag=tag.toString('base64');
  altered.envelope=Buffer.from(canonical(envelope)+'\n').toString('base64');
  const corrupt=createProtectedFixtureSession(binding,Buffer.from(canonical(altered)+'\n'));
  expectCode(()=>corrupt.unlock(material),'PASS_INTEGRITY');
  assert.equal(corrupt.keyProvider({ownerId:owner,keyId}),null);

  // Cold process restore uses a separate protected artifact and explicitly
  // private vault copy. Only the invented unlock bytes travel through stdin;
  // the process arguments and stdout contain no such material.
  const restored=join(root,'restored-vault'), restoredProtectedFile=join(root,'restored-protected.json');
  mkdirSync(restored,{mode:0o700});
  cpSync(directory,restored,{recursive:true,preserveTimestamps:true});
  copyFileSync(protectedFile,restoredProtectedFile);
  chmodSync(restored,0o700);
  chmodSync(restoredProtectedFile,0o600);
  assert.equal(statSync(restored).mode&0o777,0o700);
  assert.equal(statSync(restoredProtectedFile).mode&0o777,0o600);
  session.lock();
  const script=`
    import {readFileSync} from 'node:fs';
    import {createProtectedFixtureSession} from ${JSON.stringify(pathToFileURL(resolve('src/security/protected-fixture-provider.mjs')).href)};
    import {openPass} from ${JSON.stringify(pathToFileURL(resolve('src/service/pass.mjs')).href)};
    import {digest} from ${JSON.stringify(pathToFileURL(resolve('src/core/codec.mjs')).href)};
    const [directory,protectedFile,ownerId,keyId,memberId,recordId]=process.argv.slice(1);
    const chunks=[];
    for await(const chunk of process.stdin) chunks.push(chunk);
    const material=Buffer.concat(chunks);
    for(const chunk of chunks) chunk.fill(0);
    const session=createProtectedFixtureSession({mode:'synthetic',ownerId,keyId},readFileSync(protectedFile));
    try{
      session.unlock(material);
      const pass=openPass({mode:'synthetic',ownerId,keyId,directory,keyProvider:session.keyProvider});
      console.log(digest([pass.read({recordId,memberId,revision:null}),pass.receipt({operationId:'protected-fixture'}),pass.verify()]));
    }catch(error){
      console.error(JSON.stringify({code:error.code}));
      process.exitCode=1;
    }finally{
      material.fill(0);
      session.lock();
    }`;
  const cold=(input)=>spawnSync(process.execPath,['--input-type=module','-e',script,restored,restoredProtectedFile,owner,keyId,member,record.recordId],
    {input,encoding:'utf8',timeout:10000});
  const wrong=cold(randomBytes(32));
  assert.equal(wrong.status,1);
  assert.equal(wrong.stdout,'');
  assert.deepEqual(JSON.parse(wrong.stderr),{code:'PASS_INTEGRITY'});
  const same=cold(material);
  assert.equal(same.status,0,same.stderr);
  assert.equal(same.stdout.trim(),digest([record,receipt,verification]));
  assert.equal(same.stderr,'');
  assert.deepEqual(readdirSync(restored).sort(),names);
  names.forEach((name,i)=>assert.deepEqual(readFileSync(join(restored,name)),ciphertexts[i]));
  assert.deepEqual(readFileSync(restoredProtectedFile),encrypted);
  expectCode(()=>pass.verify(),'PASS_KEY_UNAVAILABLE');
  // Independent backup possessing the original unlock material can recover.
  // This is not a global revocation or erasure guarantee.
});

test('protected fixture envelope rejects unsupported binding, unbounded or altered bytes',t=>{
  const options={mode:'synthetic',ownerId:owner,keyId};
  const material=randomBytes(32);
  t.after(()=>material.fill(0));
  expectCode(()=>createProtectedFixtureEnvelope({...options,mode:'real'},material),'PASS_SYNTHETIC_ONLY');
  expectCode(()=>createProtectedFixtureEnvelope({...options,keyId:'fixture-key-cli'},material),'PASS_KEY_REQUIRED');
  expectCode(()=>createProtectedFixtureEnvelope({...options,ownerId:'ordinary-owner'},material),'PASS_KEY_REQUIRED');
  expectCode(()=>createProtectedFixtureEnvelope(options,'not a fixture key'),'PASS_KEY_UNAVAILABLE');
  const original=createProtectedFixtureEnvelope(options,material);
  const another=createProtectedFixtureEnvelope(options,material);
  assert.notDeepEqual(original,another);
  expectCode(()=>createProtectedFixtureSession(options,Buffer.alloc(4097)),'PASS_INTEGRITY');
  const snapshot=Buffer.from(original);
  const session=createProtectedFixtureSession(options,snapshot);
  t.after(()=>session.lock());
  snapshot.fill(0);
  session.unlock(material);
  const key=session.keyProvider({ownerId:owner,keyId});
  assert.equal(key.length,32);
  const different=createProtectedFixtureSession(options,another);
  t.after(()=>different.lock());
  different.unlock(material);
  assert.notDeepEqual(key,different.keyProvider({ownerId:owner,keyId}));
  const variants=[
    Buffer.from(original.toString().replace('{"envelope"', '{"schemaVersion":"invalid","envelope"')),
    Buffer.from(original.toString().trim()),
    Buffer.from(canonical({...JSON.parse(original),salt:Buffer.alloc(16).toString('base64')})+'\n'),
    Buffer.from(canonical({...JSON.parse(original),N:100000000})+'\n')
  ];
  for(const variant of variants){
    const denied=createProtectedFixtureSession(options,variant);
    expectCode(()=>denied.unlock(material),'PASS_INTEGRITY');
    assert.equal(denied.keyProvider({ownerId:owner,keyId}),null);
  }
});


test('authenticated malformed fixture key decode clears rejected candidate byte buffers',()=>{
  const binding={mode:'synthetic',ownerId:owner,keyId};
  const schema='fundlix-pass-protected-fixture@1';
  const material=randomBytes(32), salt=randomBytes(16);
  const wrapper=scryptSync(material,salt,32,{N:16384,r:8,p:1,maxmem:32*1024*1024});
  const short=randomBytes(31), noncanonical=randomBytes(32);
  try{
    // Authenticate the deliberately malformed payloads rather than altering a
    // tag: they reach the actual post-AEAD candidate byte decode.
    for(const [candidate,encoded] of [[short,short.toString('base64')],
      [noncanonical,noncanonical.toString('base64').replace(/=+$/u,'')]]){
      const inner=seal({schemaVersion:schema,dataKey:encoded},{...binding,keyProvider:()=>wrapper});
      const envelope=Buffer.from(canonical({schemaVersion:schema,salt:salt.toString('base64'),
        envelope:inner.toString('base64')})+'\n');
      const session=createProtectedFixtureSession(binding,envelope);
      const from=Buffer.from, captured=[];
      let matched=false;
      Buffer.from=function(value,...args){
        const result=from.call(this,value,...args);
        if(value===encoded&&args[0]==='base64'){
          captured.push(result);
          matched=result.equals(candidate);
        }
        return result;
      };
      try{
        expectCode(()=>session.unlock(material),'PASS_INTEGRITY');
        assert.equal(session.keyProvider(binding),null);
        assert.equal(matched,true,'the actual rejected decode allocated the expected fixture bytes');
        assert.ok(captured.length>0);
        captured.forEach(bytes=>assert.ok(bytes.every(byte=>byte===0),
          'rejected candidate fixture key buffer must be cleared'));
      }finally{
        Buffer.from=from;
        captured.forEach(bytes=>bytes.fill(0));
        session.lock();
      }
    }
  }finally{
    material.fill(0);wrapper.fill(0);short.fill(0);noncanonical.fill(0);
  }
});
