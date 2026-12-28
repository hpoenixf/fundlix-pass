import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { openPass } from '../src/service/pass.mjs';
import { fixture, memory, newRequest } from './fixtures.mjs';

const run = (f, replacement, target, operationId) => {
  const {directory,mode,ownerId,keyId}=f.options;
  const script = String.raw`
    import fs from 'node:fs';
    import {syncBuiltinESMExports} from 'node:module';
    import {openPass} from './src/service/pass.mjs';
    const [raw,replacement,target,operationId]=process.argv.slice(1);
    const key=fs.readFileSync(0);
    const pass=openPass({...JSON.parse(raw),keyProvider:()=>key});
    const sync=fs.fsyncSync;
    let replaced=false;
    fs.fsyncSync=(fd)=>{
      sync(fd);
      if(!replaced&&fs.fstatSync(fd).isDirectory()){
        replaced=true; fs.renameSync(replacement,target);
      }
    };
    syncBuiltinESMExports();
    try {
      console.log(JSON.stringify(pass.receipt({operationId})));
    } catch(error) {
      console.error(JSON.stringify({code:error.code})); process.exitCode=1;
    } finally { key.fill(0); }
  `;
  return spawnSync(process.execPath,['--input-type=module','-e',script,
    JSON.stringify({directory,mode,ownerId,keyId}),replacement,target,operationId],
    {input:f.key,encoding:'utf8',timeout:10000});
};

test('durable receipt refuses a different valid generation substituted during directory fsync',t=>{
  const f=fixture(t);
  const copy=join(f.root,'backup');
  cpSync(f.options.directory,copy,{recursive:true,preserveTimestamps:true});
  chmodSync(copy,0o700);
  const retained=f.pass.create(newRequest(0,'fixture-receipt',memory('fixture: first garden')));
  const divergent=openPass({...f.options,directory:copy}).create(newRequest(0,'fixture-receipt',memory('fixture: second garden')));
  assert.notEqual(divergent.requestSha256,retained.requestSha256);
  const replacement=join(copy,'generation-000001.sealed');
  const target=join(f.options.directory,'generation-000001.sealed');
  const alternate=readFileSync(replacement);
  const result=run(f,replacement,target,retained.operationId);
  assert.deepEqual(readFileSync(target),alternate);
  assert.deepEqual(f.pass.receipt({operationId:retained.operationId}),divergent);
  assert.equal(result.status,1,'must not return stale durable receipt');
  assert.equal(JSON.parse(result.stderr).code,'PASS_OUTCOME_UNKNOWN');
  assert.equal(result.stdout,'');
});

test('durable receipt refuses identical bytes substituted at an earlier generation name',t=>{
  const f=fixture(t);
  const retained=f.pass.create(newRequest(0,'fixture-receipt',memory()));
  const target=join(f.options.directory,'generation-000000.sealed');
  const original=readFileSync(target);
  const replacement=join(f.root,'replacement.sealed');
  writeFileSync(replacement,original,{mode:0o600});
  const result=run(f,replacement,target,retained.operationId);
  assert.deepEqual(readFileSync(target),original);
  assert.equal(result.status,1);
  assert.equal(JSON.parse(result.stderr).code,'PASS_OUTCOME_UNKNOWN');
  assert.equal(result.stdout,'');
  // Explicit new observation is allowed; never overwrite the replacement.
  assert.deepEqual(f.pass.receipt({operationId:retained.operationId}),retained);
});

test('durable receipt allows a legitimate extension without invalidating the committed prefix',t=>{
  const f=fixture(t);
  const retained=f.pass.create(newRequest(0,'fixture-receipt',memory()));
  const copy=join(f.root,'backup');
  cpSync(f.options.directory,copy,{recursive:true,preserveTimestamps:true});
  chmodSync(copy,0o700);
  const extension=openPass({...f.options,directory:copy}).create(
    newRequest(1,'fixture-extension',memory('fixture: second garden')));
  const replacement=join(copy,'generation-000002.sealed');
  const target=join(f.options.directory,'generation-000002.sealed');
  const result=run(f,replacement,target,retained.operationId);
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),retained);
  assert.deepEqual(f.pass.receipt({operationId:extension.operationId}),extension);
});
