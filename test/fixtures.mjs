import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { initPass, openPass } from '../src/service/pass.mjs';

export const owner = 'fixture-owner-demo';
export const member = 'fixture-member-main';
export const other = 'fixture-member-other';
export const provenance = { source: 'synthetic-fixture', asOf: '2026-01-31', evidenceSha256: null };
export const memory = (text = 'fixture: prefers dewdrop tea', memberId = member) => ({
  kind: 'memory',
  memberId,
  provenance,
  value: { category: 'preference', confidence: 'self-reported', text }
});
export const ledger = {
  kind: 'ledger',
  memberId: member,
  provenance,
  value: {
    entryType: 'income',
    currency: 'CNY',
    amountMinor: '123456789012345',
    period: '2026-01',
    occurredOn: '2026-01-15'
  }
};
export const policy = {
  kind: 'policy',
  memberId: other,
  provenance,
  value: {
    policyType: 'medical',
    currency: 'HKD',
    coverageMinor: '25000000',
    premiumMinor: '90000',
    frequency: 'annual',
    coverageFrom: '2026-01-01',
    coverageThrough: '2026-12-31',
    renewalOn: '2026-12-01',
    documentSha256: 'a'.repeat(64)
  }
};
export const newRequest = (generation, operationId, input) => ({
  expectedGeneration: generation,
  operationId,
  input
});
export function workspace(t) {
  const base = resolve('test-output');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'synthetic-pass-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
export function fixture(t, name = 'vault') {
  const root = workspace(t);
  const key = randomBytes(32);
  const options = {
    directory: join(root, name),
    mode: 'synthetic',
    ownerId: owner,
    keyId: 'fixture-key-tests',
    keyProvider: () => key
  };
  initPass(options, { members: [other, member] });
  return {
    root,
    options,
    key,
    get pass() {
      return openPass(options);
    }
  };
}
export const select = (recordIds, members = [member, other]) => ({ recordIds, members });
export const read = (recordId, memberId = member, revision = null) => ({
  recordId,
  memberId,
  revision
});
export const memberList = (members = [member], includeDeleted = false) => ({
  members,
  kind: null,
  includeDeleted
});
export function importInto(pass, bundle, operationId) {
  const preview = pass.previewImport(bundle);
  const request = {
    operationId,
    expectedGeneration: preview.expectedGeneration,
    previewSha256: preview.sha256,
    bundle
  };
  return { preview, request, receipt: pass.commitImport(request) };
}
