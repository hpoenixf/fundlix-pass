import test from 'node:test';
import assert from 'node:assert/strict';
import { selectFinancialSummary } from '@fundlix/pass/financial-document';
import { fixture, owner, member, other, ledger, policy, memory, newRequest, read } from './fixtures.mjs';

test('disclose only confirmed financial fields; keep money and units together', (t) => {
  const { pass } = fixture(t);
  const scope = { mode: 'synthetic', ownerId: owner, members: [other, member] };
  function add(input) {
    const result = pass.create(newRequest(pass.verify().generation, 'create-' + input.kind, input));
    const recordId = result.changes[0].recordId;
    return {recordId, memberId: input.memberId, expectedSha256: pass.read(read(recordId, input.memberId)).sha256};
  }
  const a = add(ledger), b = add({...policy, value:{...policy.value, renewalOn:null}}), c = add(memory());
  const select = (s, fields, binding = scope) => selectFinancialSummary(pass, binding, {...s, fields});
  const before = pass.verify();
  assert.deepEqual(select(a, ['amount']), {mode:'synthetic',kind:'ledger',
    fields:{amount:{minor:'123456789012345',currency:'CNY'}}});
  assert.deepEqual(select(b, ['premium','renewalOn']), {mode:'synthetic',kind:'policy',
    fields:{premium:{minor:'90000',currency:'HKD',frequency:'annual'},renewalOn:null}});
  for (const f of [[], ['documentSha256'], ['constructor'], ['coverage','coverage'], ['amount'], ['memberId']])
    assert.throws(() => select(b, f), {code:'PASS_SELECTION_REQUIRED'});
  assert.throws(() => select(c,['amount']), {code:'PASS_SELECTION_REQUIRED'});
  assert.throws(() => select(b,['premium'], {...scope,members:[member]}), {code:'PASS_SCOPE_DENIED'});
  assert.throws(() => select(b,['premium'], {...scope,ownerId:'fixture-owner-second'}), {code:'PASS_SCOPE_DENIED'});
  assert.throws(() => select({...b, expectedSha256:'0'.repeat(64)},['premium']), {code:'PASS_RECORD_CONFLICT'});
  assert.deepEqual(pass.verify(),before);
  const req = {operationId:'remove-policy',expectedGeneration:before.generation,recordId:b.recordId,
    memberId:other,expectedSha256:b.expectedSha256};
  pass.remove(req);
  assert.throws(() => select(b,['premium']),{code:'PASS_RECORD_CONFLICT'});
});
