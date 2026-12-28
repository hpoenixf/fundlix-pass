import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { sha256, digest } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { persistProtectedFixtureEnvelope, readProtectedFixtureEnvelope } from '../src/security/protected-fixture-key-file.mjs';
import { owner, member, ledger, newRequest, read, workspace } from './fixtures.mjs';

const NAME='protected-fixture-key.sealed';
const select=bytes=>({envelopeSha256:sha256(bytes),byteLength:bytes.length});
const reject=(fn,code)=>assert.throws(fn,{code});
function fixture(t, name='key-dir') {
  const root=workspace(t), directory=join(root,name);
  mkdirSync(directory,{mode:0o700});
  const binding={mode:'synthetic',ownerId:owner,keyId:'fixture-key-file-proof'};
  const material=randomBytes(32), envelope=createProtectedFixtureEnvelope(binding,material);
  t.after(()=>material.fill(0));
  return {root,binding,material,envelope,directory,options:{...binding,directory},selection:select(envelope)};
}
const fileSnapshot=dir=>readdirSync(dir).sort().map(name=>({name,sha:sha256(readFileSync(join(dir,name)))}));

const urls={
  provider:pathToFileURL(resolve('src/security/protected-fixture-provider.mjs')).href,
  storage:pathToFileURL(resolve('src/security/protected-fixture-key-file.mjs')).href,
  service:pathToFileURL(resolve('src/service/pass.mjs')).href,codec:pathToFileURL(resolve('src/core/codec.mjs')).href
};
const script=`
 import fs from 'node:fs';
 import {syncBuiltinESMExports} from 'node:module';
 const [action,rawOptions,rawSelection,vault,recordId,memberId]=process.argv.slice(1);
 const options=JSON.parse(rawOptions),selection=JSON.parse(rawSelection);
 const {persistProtectedFixtureEnvelope,readProtectedFixtureEnvelope}=await import(${JSON.stringify(urls.storage)});
 const {createProtectedFixtureSession}=await import(${JSON.stringify(urls.provider)});
 const {openPass}=await import(${JSON.stringify(urls.service)});
 const {digest}=await import(${JSON.stringify(urls.codec)});
 const chunks=[]; for await(const chunk of process.stdin)chunks.push(chunk);
 const all=Buffer.concat(chunks);for(const chunk of chunks)chunk.fill(0);
 const material=all.subarray(0,32),envelope=all.subarray(32);
 let session;
 try {
   if(action==='stop-before-link'){
     fs.linkSync=()=>process.exit(77);syncBuiltinESMExports();
   }
   if(action==='lose-link-ack'){
     const link=fs.linkSync;
     fs.linkSync=(...args)=>{link(...args);throw Object.assign(Error('fixture lost acknowledgement'),{code:'EIO'});};
     syncBuiltinESMExports();
   }
   if(action==='fail-after-link'){
     let linked=false;
     const link=fs.linkSync, sync=fs.fsyncSync;
     fs.linkSync=(...args)=>{link(...args);linked=true;};
     fs.fsyncSync=(fd)=>{if(linked && fs.fstatSync(fd).isDirectory())throw Error('fixture interruption');sync(fd);};
     syncBuiltinESMExports();
   }
   if(action==='replace-after-sync'||action==='read-replace-after-sync'){
     const sync=fs.fsyncSync;
     let replaced=false;
     fs.fsyncSync=(fd)=>{
       sync(fd);
       if(!replaced&&fs.fstatSync(fd).isDirectory()){
         replaced=true;
         fs.renameSync(vault,options.directory+'/protected-fixture-key.sealed');
       }
     };
     syncBuiltinESMExports();
   }
   if(action==='read-replace-after-sync'){
     readProtectedFixtureEnvelope(options,selection,material);
     console.log(JSON.stringify({status:'read-back'}));
   }else if(action==='recover'){
     const encrypted=readProtectedFixtureEnvelope(options,selection,material);
     const {directory:_,...binding}=options;
     session=createProtectedFixtureSession(binding,encrypted);session.unlock(material);
     const pass=openPass({...binding,directory:vault,keyProvider:session.keyProvider});
     console.log(JSON.stringify({envelopeSha256:digest(Array.from(encrypted)),
       factSha256:digest([pass.read({recordId,memberId,revision:null}),pass.receipt({operationId:'ledger-file'}),pass.verify()])}));
   }else console.log(JSON.stringify(persistProtectedFixtureEnvelope(options,selection,envelope,material)));
 }catch(error){console.error(JSON.stringify({code:error.code}));process.exitCode=1;}
 finally{all.fill(0);session?.lock();}`;
function child(f, action, envelope=f.envelope, extras=[]){
  const args=['--input-type=module','-e',script,action,JSON.stringify(f.options),JSON.stringify(select(envelope)),...extras];
  const input=Buffer.concat([f.material,envelope]);
  const result=spawnSync(process.execPath,args,{input,encoding:'utf8',timeout:10000});
  input.fill(0);
  return result;
}
function concurrent(f,envelope){
  return new Promise((res,rej)=>{
    const p=spawn(process.execPath,['--input-type=module','-e',script,'persist',JSON.stringify(f.options),
      JSON.stringify(select(envelope))],{stdio:['pipe','pipe','pipe']});
    let stdout='',stderr='';
    p.stdout.setEncoding('utf8');p.stdout.on('data',x=>stdout+=x);
    p.stderr.setEncoding('utf8');p.stderr.on('data',x=>stderr+=x);
    p.on('error',rej);p.on('close',status=>res({status,stdout,stderr}));
    const input=Buffer.concat([f.material,envelope]);
    p.stdin.end(input,()=>input.fill(0));
  });
}

test('immutable private encrypted key file, exact retry, explicit cold unlock and wrong-key no write',t=>{
  const f=fixture(t), wrongMaterial=randomBytes(32);
  t.after(()=>wrongMaterial.fill(0));
  reject(()=>persistProtectedFixtureEnvelope(f.options,f.selection,f.envelope,wrongMaterial),'PASS_INTEGRITY');
  reject(()=>persistProtectedFixtureEnvelope(f.options,{...f.selection,envelopeSha256:'0'.repeat(64)},f.envelope,f.material),'PASS_KEY_ENVELOPE_CONFLICT');
  reject(()=>persistProtectedFixtureEnvelope({...f.options,mode:'real'},f.selection,f.envelope,f.material),'PASS_SYNTHETIC_ONLY');
  assert.deepEqual(readdirSync(f.directory),[]);
  const result=persistProtectedFixtureEnvelope(f.options,f.selection,f.envelope,f.material);
  assert.deepEqual(result,{schemaVersion:'fundlix-pass-protected-fixture-file@1',status:'persisted',...f.selection});
  assert.deepEqual(readdirSync(f.directory),[NAME]);
  const path=join(f.directory,NAME), original=fileSnapshot(f.directory);
  assert.equal(statSync(path).mode&0o777,0o600);
  assert.deepEqual(readFileSync(path),f.envelope);
  for(const encoding of [undefined,'hex','base64'])
    assert.equal(readFileSync(path).includes(encoding?Buffer.from(f.material.toString(encoding)):f.material),false);
  assert.deepEqual(persistProtectedFixtureEnvelope(f.options,f.selection,f.envelope,f.material),result);
  const another=createProtectedFixtureEnvelope(f.binding,f.material);
  reject(()=>persistProtectedFixtureEnvelope(f.options,select(another),another,f.material),'PASS_KEY_ENVELOPE_CONFLICT');
  reject(()=>readProtectedFixtureEnvelope(f.options,f.selection,wrongMaterial),'PASS_INTEGRITY');
  assert.deepEqual(fileSnapshot(f.directory),original);
  const encrypted=readProtectedFixtureEnvelope(f.options,f.selection,f.material);
  const session=createProtectedFixtureSession(f.binding,encrypted);
  t.after(()=>session.lock());
  session.unlock(f.material);
  const vault={...f.binding,directory:join(f.root,'vault'),keyProvider:session.keyProvider};
  initPass(vault,{members:[member]});
  const pass=openPass(vault), receipt=pass.create(newRequest(0,'ledger-file',ledger));
  const record=pass.read(read(receipt.changes[0].recordId)), verified=pass.verify();
  const key=session.keyProvider(f.binding);
  for(const encoding of [undefined,'hex','base64'])
    assert.equal(readFileSync(path).includes(encoding?Buffer.from(key.toString(encoding)):key),false);
  session.lock();
  reject(()=>pass.verify(),'PASS_KEY_UNAVAILABLE');
  const cold=child(f,'recover',f.envelope,[vault.directory,record.recordId,member]);
  assert.equal(cold.status,0,cold.stderr);
  assert.deepEqual(JSON.parse(cold.stdout),{envelopeSha256:digest(Array.from(encrypted)),
    factSha256:digest([record,receipt,verified])});
  assert.deepEqual(fileSnapshot(f.directory),original);
});

test('reject symlink, nonregular file, public directory, missing/corrupt/wrong envelope without replacement',t=>{
  const f=fixture(t);
  const target=join(f.root,'other'), symlink=join(f.root,'symlink-key-dir');
  mkdirSync(target,{mode:0o700});symlinkSync(target,symlink);
  reject(()=>persistProtectedFixtureEnvelope({...f.options,directory:symlink},f.selection,f.envelope,f.material),'PASS_UNSAFE_STORAGE');
  chmodSync(target,0o755);
  reject(()=>persistProtectedFixtureEnvelope({...f.options,directory:target},f.selection,f.envelope,f.material),'PASS_UNSAFE_STORAGE');
  const missing=join(f.root,'missing');
  reject(()=>readProtectedFixtureEnvelope({...f.options,directory:missing},f.selection,f.material),'PASS_STORAGE_UNAVAILABLE');
  assert.equal(existsSync(missing),false);
  const outside=join(f.root,'outside');
  writeFileSync(outside,Buffer.from('fixture: not an envelope'),{mode:0o600});
  symlinkSync(outside,join(f.directory,NAME));
  assert.throws(()=>persistProtectedFixtureEnvelope(f.options,f.selection,f.envelope,f.material));
  assert.equal(readFileSync(outside,'utf8'),'fixture: not an envelope');
  const separate=fixture(t);
  mkdirSync(join(separate.directory,NAME),{mode:0o700});
  reject(()=>persistProtectedFixtureEnvelope(separate.options,separate.selection,separate.envelope,separate.material),'PASS_UNSAFE_STORAGE');
  assert.equal(statSync(join(separate.directory,NAME)).isDirectory(),true);
  const corrupt=fixture(t), malformed=Buffer.from('invalid fixture bytes');
  writeFileSync(join(corrupt.directory,NAME),malformed,{mode:0o600});
  const before=fileSnapshot(corrupt.directory);
  reject(()=>readProtectedFixtureEnvelope(corrupt.options,select(malformed),corrupt.material),'PASS_INTEGRITY');
  reject(()=>persistProtectedFixtureEnvelope(corrupt.options,corrupt.selection,corrupt.envelope,corrupt.material),'PASS_KEY_ENVELOPE_CONFLICT');
  assert.deepEqual(fileSnapshot(corrupt.directory),before);
});

test('two independent writers same envelope are idempotent; competing distinct envelope never overwrites',async t=>{
  const f=fixture(t), a=await Promise.all([concurrent(f,f.envelope),concurrent(f,f.envelope)]);
  for(const r of a){assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),
    {schemaVersion:'fundlix-pass-protected-fixture-file@1',status:'persisted',...f.selection});}
  assert.deepEqual(readdirSync(f.directory),[NAME]);
  assert.deepEqual(readFileSync(join(f.directory,NAME)),f.envelope);
  const g=fixture(t), another=createProtectedFixtureEnvelope(g.binding,g.material);
  const competing=[g.envelope,another], outcomes=await Promise.all(competing.map(v=>concurrent(g,v)));
  const winner=outcomes.findIndex(v=>v.status===0), loser=outcomes.findIndex(v=>v.status===1);
  assert.notEqual(winner,-1);assert.notEqual(loser,-1);
  assert.deepEqual(JSON.parse(outcomes[loser].stderr),{code:'PASS_KEY_ENVELOPE_CONFLICT'});
  assert.deepEqual(readFileSync(join(g.directory,NAME)),competing[winner]);
  assert.deepEqual(readdirSync(g.directory),[NAME]);
});

test('real child interruption before link does not acknowledge; post-link fsync failure is unknown then recover exact bytes',t=>{
  const f=fixture(t), interrupted=child(f,'stop-before-link');
  assert.equal(interrupted.status,77);
  assert.equal(interrupted.stdout,'');
  assert.equal(existsSync(join(f.directory,NAME)),false);
  const before=fileSnapshot(f.directory);
  assert.equal(before.length,1);
  assert.match(before[0].name,/^pending-key-/u);
  assert.deepEqual(readFileSync(join(f.directory,before[0].name)),f.envelope);
  reject(()=>readProtectedFixtureEnvelope(f.options,f.selection,f.material),'PASS_STORAGE_UNAVAILABLE');
  assert.deepEqual(fileSnapshot(f.directory),before);
  persistProtectedFixtureEnvelope(f.options,f.selection,f.envelope,f.material);
  assert.deepEqual(readProtectedFixtureEnvelope(f.options,f.selection,f.material),f.envelope);
  // A pending file from an interrupted process is not guessed/deleted.
  assert.deepEqual(readFileSync(join(f.directory,before[0].name)),f.envelope);
  const g=fixture(t), unknown=child(g,'fail-after-link');
  assert.equal(unknown.status,1,unknown.stderr);
  assert.equal(unknown.stdout,'');
  assert.deepEqual(JSON.parse(unknown.stderr),{code:'PASS_OUTCOME_UNKNOWN'});
  const published=fileSnapshot(g.directory);
  assert.deepEqual(readProtectedFixtureEnvelope(g.options,g.selection,g.material),g.envelope);
  assert.deepEqual(fileSnapshot(g.directory),published);
});

test('a real key-envelope link with a lost acknowledgement is unknown, not safely absent',t=>{
  const f=fixture(t), lost=child(f,'lose-link-ack');
  assert.equal(lost.status,1,lost.stderr);
  assert.equal(lost.stdout,'');
  // The final file WAS published even though the call reported an error.
  assert.deepEqual(readFileSync(join(f.directory,NAME)),f.envelope);
  const before=fileSnapshot(f.directory);
  assert.deepEqual(JSON.parse(lost.stderr),{code:'PASS_OUTCOME_UNKNOWN'});
  const another=createProtectedFixtureEnvelope(f.binding,f.material);
  reject(()=>persistProtectedFixtureEnvelope(f.options,select(another),another,f.material),'PASS_KEY_ENVELOPE_CONFLICT');
  assert.deepEqual(readProtectedFixtureEnvelope(f.options,f.selection,f.material),f.envelope);
  assert.deepEqual(fileSnapshot(f.directory),before);
});


test('named encrypted envelope replaced during directory synchronization is not acknowledged',t=>{
  for(const [action,existing,identical] of [
    ['replace-after-sync',false,false],
    ['replace-after-sync',true,true],
    ['read-replace-after-sync',true,false]
  ]){
    const f=fixture(t);
    const another=identical?f.envelope:createProtectedFixtureEnvelope(f.binding,f.material);
    const replacement=join(f.root,'replacement.sealed');
    writeFileSync(replacement,another,{mode:0o600});
    if(existing)persistProtectedFixtureEnvelope(f.options,f.selection,f.envelope,f.material);
    const result=child(f,action,f.envelope,[replacement]);
    assert.equal(result.status,1,result.stderr);
    assert.equal(result.stdout,'');
    assert.deepEqual(JSON.parse(result.stderr),{code:'PASS_OUTCOME_UNKNOWN'});
    assert.deepEqual(readdirSync(f.directory),[NAME]);
    assert.deepEqual(readFileSync(join(f.directory,NAME)),another);
    if(!identical)reject(()=>readProtectedFixtureEnvelope(f.options,f.selection,f.material),'PASS_KEY_ENVELOPE_CONFLICT');
    assert.deepEqual(readProtectedFixtureEnvelope(f.options,select(another),f.material),another);
  }
});
