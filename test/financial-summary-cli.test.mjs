import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { cpSync, mkdirSync } from 'node:fs';
import { workspace, owner, member, other, ledger, policy, newRequest } from './fixtures.mjs';

test('cold CLI shares only explicit financial fields, with no new operation', (t) => {
  const root = workspace(t), consumer = join(root, 'consumer'), dir = join(root, 'vault');
  mkdirSync(consumer);
  cpSync(resolve('src'), join(consumer, 'src'), { recursive: true });
  const cli = join(consumer, 'src', 'cli.mjs');
  const call = (command, input) => spawnSync(process.execPath,
    [cli, '--synthetic', '--vault', dir, '--owner', owner, command],
    {input: input === undefined ? undefined : JSON.stringify(input), encoding:'utf8', timeout:10000});
  const ok = (command, input) => {
    const r = call(command, input);
    assert.equal(r.status,0,r.stderr);
    assert.equal(r.stderr,'');
    return JSON.parse(r.stdout);
  };
  const error = (input, code) => {
    const r = call('financial-summary', input);
    assert.equal(r.status,1,r.stderr);
    assert.equal(r.stdout,'');
    assert.deepEqual(JSON.parse(r.stderr),{schemaVersion:'fundlix-pass-error@1',code});
  };
  ok('init',{members:[member,other]});
  ok('create',newRequest(0,'add-ledger',ledger));
  const saved = ok('create',newRequest(1,'add-policy',policy));
  const recordId = saved.changes[0].recordId;
  const current = ok('read',{recordId,memberId:other,revision:null});
  const selection = {members:[other],recordId,memberId:other,
    expectedSha256:current.sha256,fields:['renewalOn']};
  const before = ok('verify');
  assert.deepEqual(ok('financial-summary',selection),
    {mode:'synthetic',kind:'policy',fields:{renewalOn:'2026-12-01'}});
  assert.deepEqual(ok('financial-summary',{...selection,fields:['premium']}),
    {mode:'synthetic',kind:'policy',fields:{premium:{minor:'90000',currency:'HKD',frequency:'annual'}}});
  error({...selection,fields:['documentSha256']},'PASS_SELECTION_REQUIRED');
  error({...selection,members:[member]},'PASS_SCOPE_DENIED');
  error({...selection,expectedSha256:'0'.repeat(64)},'PASS_RECORD_CONFLICT');
  error({...selection,includeRaw:true},'PASS_SELECTION_REQUIRED');
  assert.deepEqual(ok('verify'),before);
  assert.deepEqual(ok('receipt',{operationId:'add-policy'}),saved);
  ok('delete',{operationId:'remove-policy',expectedGeneration:2,recordId,memberId:other,
    expectedSha256:current.sha256});
  error(selection,'PASS_RECORD_CONFLICT');
});
