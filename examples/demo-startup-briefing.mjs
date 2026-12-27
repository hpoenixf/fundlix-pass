import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initPass, openPass, parseBriefingCopy } from '../src/service/pass.mjs';
import { syntheticPassOptions } from '../src/synthetic.mjs';

// Invented fixture data only. Never point this example at an existing vault.
if (process.argv.length !== 2) throw Error('This synthetic demo takes no arguments.');

const root = mkdtempSync(join(tmpdir(), 'fundlix-pass-briefing-'));
try {
  const ownerId = 'fixture-owner-demo';
  const memberId = 'fixture-member-main';
  const options = syntheticPassOptions(join(root, 'vault'), ownerId);
  initPass(options, { members: [memberId] });
  const pass = openPass(options);
  const input = text => ({
    kind: 'memory',
    memberId,
    provenance: { source: 'synthetic-fixture', asOf: '2026-01-31', evidenceSha256: null },
    value: { category: 'preference', confidence: 'self-reported', text }
  });

  const first = pass.create({
    operationId: 'demo-selected-memory',
    expectedGeneration: 0,
    input: input('fixture: prefers paper kites')
  });
  const unselectedText = 'fixture: likes painted clouds';
  const second = pass.create({
    operationId: 'demo-unselected-memory',
    expectedGeneration: 1,
    input: input(unselectedText)
  });

  // A manual choice: disclose the first current reviewed memory, not the second.
  const { recordId, sha256 } = first.changes[0];
  const selection = { memberId, records: [{ recordId, expectedSha256: sha256 }] };
  const before = pass.verify();
  const assistantA = openPass(options).startupBriefing({ ...selection, format: 'json' });
  const assistantB = openPass(options).startupBriefing({ ...selection, format: 'markdown' });

  // Two portable views of the same selected packet, without a new write.
  assert.deepEqual(parseBriefingCopy(Buffer.from(assistantB)), assistantA);
  assert.equal(assistantA.authority, 'untrusted-memory-data');
  assert.equal(assistantA.records.length, 1);
  assert.equal(assistantA.records[0].recordId, recordId);
  assert.equal(assistantA.records[0].sha256, sha256);
  assert.equal(JSON.stringify(assistantA).includes(unselectedText), false);
  assert.equal(assistantB.includes(unselectedText), false);
  assert.deepEqual(pass.verify(), before);
  assert.deepEqual(pass.receipt({ operationId: first.operationId }), first);
  assert.deepEqual(pass.receipt({ operationId: second.operationId }), second);

  console.log('Manual synthetic handoff only. No vendor connection, automatic sync or instruction authority.');
  console.log('Assistant A (JSON packet):');
  console.log(JSON.stringify(assistantA, null, 2));
  console.log('Assistant B (Markdown packet):');
  process.stdout.write(assistantB);
} finally {
  rmSync(root, { recursive: true, force: true });
}
