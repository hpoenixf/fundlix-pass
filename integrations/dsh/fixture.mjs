import { initPass, openPass } from '@fundlix/pass';
import { syntheticPassOptions } from '@fundlix/pass/synthetic';
import { join } from 'node:path';

export function fixture(root) {
  const ownerId = 'fixture-owner-demo';
  const memberId = 'fixture-member-main';
  const vault = join(root, 'vault');
  const options = syntheticPassOptions(vault, ownerId);
  initPass(options, { members: [memberId] });
  const pass = openPass(options);
  const memory = text => ({
    kind: 'memory', memberId,
    provenance: { source: 'synthetic-fixture', asOf: '2026-01-31', evidenceSha256: null },
    value: { category: 'preference', confidence: 'self-reported', text }
  });
  const create = (text, index) => pass.create({
    operationId: 'dsh-demo-' + index, expectedGeneration: index, input: memory(text)
  }).changes[0];
  const { recordId, sha256 } = create('fixture: prefers paper kites', 0);
  const other = create('fixture: likes painted clouds', 1);
  const grant = { synthetic: true, vault, ownerId, memberId, recordId, sha256 };
  return { grant, other, pass, memory };
}
