import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const adapterUrl = new URL('../src/import/conversation.mjs', import.meta.url).href;
const source = () => JSON.parse(readFileSync(new URL('../examples/fixture-conversation-preview.json', import.meta.url), 'utf8'));

test('ordinary public SDK and neutral archive confirmation work without the format adapter', async (t) => {
  // Model an unavailable optional format adapter, not an alternative
  // validator or a substitute service. All actual ordinary operations run.
  let adapterLoads = 0;
  const hooks = registerHooks({
    load(url, context, nextLoad) {
      if (url === adapterUrl) {
        adapterLoads++;
        throw new Error('optional conversation-format adapter unavailable');
      }
      return nextLoad(url, context);
    }
  });
  try {
    const { openPass } = await import('@fundlix/pass');
    const { fixture, owner, member, other, memory, ledger, read, select, newRequest, importInto } =
      await import('./fixtures.mjs');
    const a = fixture(t);
    const b = fixture(t);
    const pass = a.pass;
    const created = pass.create(newRequest(0, 'memory', memory('fixture: prefers paper kites')));
    const money = pass.create(newRequest(1, 'ledger', ledger));
    pass.create(newRequest(2, 'other', memory('fixture: unrelated paper boats', other)));
    const record = created.changes[0];
    assert.equal(openPass(a.options).read(read(record.recordId)).value.text, 'fixture: prefers paper kites');
    assert.deepEqual(openPass(a.options).receipt({ operationId: 'memory' }), created);
    const bundle = pass.exportRecords(select([record.recordId, money.changes[0].recordId], [member]));
    assert.equal(bundle.records.length, 2);
    const imported = importInto(b.pass, bundle, 'selected-import');
    assert.equal(imported.preview.eligible, true);
    assert.equal(imported.receipt.changes.length, 2);
    assert.deepEqual(b.pass.read(read(record.recordId)), pass.read(read(record.recordId)));
    assert.deepEqual(b.pass.read(read(money.changes[0].recordId)), pass.read(read(money.changes[0].recordId)));
    const briefing = { memberId: member, records: [{ recordId: record.recordId, expectedSha256: record.sha256 }], format: 'json' };
    assert.deepEqual(b.pass.startupBriefing(briefing), pass.startupBriefing(briefing));
    assert.equal(b.pass.list({ members: [member, other], kind: null, includeDeleted: false }).length, 2);
    const updated = b.pass.update({
      operationId: 'update-selected', expectedGeneration: imported.receipt.generation,
      recordId: record.recordId, expectedSha256: record.sha256, input: memory('fixture: prefers golden kites')
    });
    assert.equal(b.pass.read(read(record.recordId)).revision, 2);
    const deleted = b.pass.remove({
      operationId: 'remove-selected', expectedGeneration: updated.generation,
      recordId: record.recordId, memberId: member, expectedSha256: updated.changes[0].sha256
    });
    assert.equal(openPass(b.options).read(read(record.recordId)).status, 'deleted');
    assert.equal(b.pass.read(read(record.recordId, member, 1)).value.text, 'fixture: prefers paper kites');
    assert.deepEqual(b.pass.receipt({ operationId: 'remove-selected' }), deleted);
    assert.equal(pass.read(read(record.recordId)).status, 'active', 'source stays independent');

    // The same canonical archive codec is available to the service without
    // either format converter. Keep the existing selected confirmation path.
    const { previewConversationExtraction } = await import('../src/domain/conversation.mjs');
    const c = fixture(t);
    const request = source();
    const scope = { mode: 'synthetic', ownerId: owner, members: request.members };
    const preview = previewConversationExtraction(scope, request.archive, request.selectedMessageIds, request.extraction, []);
    const confirmed = {
      ...request, operationId: 'confirm-normalized', expectedGeneration: 0,
      previewSha256: preview.sha256, selectedCandidateIds: [preview.rows[0].candidateId]
    };
    const result = c.pass.commitExtraction(confirmed);
    assert.deepEqual(c.pass.receipt({ operationId: confirmed.operationId }), result);
    assert.equal(c.pass.verify().generation, 1);
    assert.equal(c.pass.read(read(result.changes[0].recordId)).value.confidence, 'unverified');
    assert.deepEqual(c.pass.commitExtraction(confirmed), result);
    assert.equal(c.pass.verify().generation, 1);
    assert.equal(adapterLoads, 0);
  } finally {
    hooks.deregister();
  }
});

test('existing public formats and neutral extraction have one canonical archive and preview', async () => {
  const api = await import('@fundlix/pass/conversation-import');
  const core = await import('../src/domain/conversation.mjs');
  assert.deepEqual(Object.keys(api).sort(), [
    'normalizeChatGPTConversation', 'normalizeTaggedConversation',
    'prepareConversationExtraction', 'previewConversationExtraction'
  ]);
  assert.equal(api.prepareConversationExtraction, core.prepareConversationExtraction);
  assert.equal(api.previewConversationExtraction, core.previewConversationExtraction);
  const fixture = JSON.parse(readFileSync(new URL('../examples/fixture-chatgpt-conversations.json', import.meta.url), 'utf8'))[0];
  const scope = { mode: 'synthetic', ownerId: 'fixture-owner-demo', members: ['fixture-member-main'] };
  const sourceId = 'fixture-source-chatgpt', archiveId = 'fixture-archive-chatgpt-tea';
  const archive = api.normalizeChatGPTConversation(scope, { sourceId, archiveId, chatgptConversation: fixture });
  const tagged = api.normalizeTaggedConversation(scope, { sourceId, archiveId, transcript: [
    '### fixture-conversation-tea fixture-message-first user 2026-01-31T00:15:00.123Z',
    'fixture: I now prefer dewdrop tea.', '',
    '### fixture-conversation-tea fixture-message-reply assistant null',
    'fixture: You prefer dewdrop tea.'
  ].join('\n') });
  assert.deepEqual(tagged, archive);
  const ids = ['fixture-message-first'];
  const packet = core.prepareConversationExtraction(scope, archive, ids);
  assert.deepEqual(api.prepareConversationExtraction(scope, tagged, ids), packet);
  const extraction = { schemaVersion: 'fundlix-pass-extraction-proposals@1', packetSha256: packet.sha256, proposals: [{
    candidateId: 'fixture-candidate-tea', memberId: scope.members[0], category: 'preference',
    assertion: 'explicit', text: 'fixture: prefers dewdrop tea', evidenceMessageId: ids[0], timeReference: 'absolute'
  }] };
  const preview = core.previewConversationExtraction(scope, archive, ids, extraction, []);
  assert.equal(preview.rows[0].status, 'review-required');
  assert.equal(preview.rows[0].confidence, 'unverified');
  assert.deepEqual(api.previewConversationExtraction(scope, tagged, ids, extraction, []), preview);
});
