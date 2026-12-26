import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { canonical, digest, sha256 } from '../src/core/codec.mjs';
import {
  normalizeChatGPTConversation, prepareConversationExtraction
} from '../src/import/conversation.mjs';
import { workspace, owner, member, other, memory, newRequest, read } from './fixtures.mjs';

const fixtureExport = () => JSON.parse(readFileSync(new URL('../examples/fixture-chatgpt-conversations.json', import.meta.url)));
const scope = { mode: 'synthetic', ownerId: owner, members: [member] };
const request = () => ({
  sourceId: 'fixture-source-chatgpt',
  archiveId: 'fixture-archive-chatgpt-tea',
  chatgptConversation: fixtureExport()[0]
});
const first = 'fixture-message-first', last = 'fixture-message-reply', root = 'client-created-root';
const snapshot = dir => readdirSync(dir).sort().map(name => ({
  name, sha256: sha256(readFileSync(join(dir, name)))
}));
const reject = (fn, code = 'PASS_CONVERSATION_INVALID') => assert.throws(fn, e => e.code === code);

test('single selected export-shaped conversation preserves exact reconstructable source identities, time and parent order', () => {
  const input = request(), old = structuredClone(input), archive = normalizeChatGPTConversation(scope, input);
  assert.deepEqual(input, old, 'caller data untouched');
  assert.deepEqual(archive, {
    schemaVersion: 'fundlix-pass-conversation-archive@1',
    mode: 'synthetic', ownerId: owner,
    source: {
      format: 'normalized-synthetic-export@1', sourceId: input.sourceId, archiveId: input.archiveId
    },
    messages: [
      {
        conversationId: 'fixture-conversation-tea', messageId: first, role: 'user',
        sentAt: '2026-01-31T00:15:00.123Z', text: 'fixture: I now prefer dewdrop tea.'
      },
      {
        conversationId: 'fixture-conversation-tea', messageId: last, role: 'assistant',
        sentAt: null, text: 'fixture: You prefer dewdrop tea.'
      }
    ]
  });
  assert.doesNotMatch(canonical(archive), /unrelated imaginary garden/u);
  const { chatgptConversation: original } = input;
  const restored = Object.fromEntries(archive.messages.map((row, i) => [row.messageId, {
    id: row.messageId,
    parent: archive.messages[i - 1]?.messageId ?? root,
    children: i + 1 < archive.messages.length ? [archive.messages[i+1].messageId] : [],
    message: {
      id: row.messageId, author: { role: row.role },
      create_time: row.sentAt === null ? null : Date.parse(row.sentAt) / 1000,
      content: { content_type: 'text', parts: [row.text] }
    }
  }]));
  restored[root] = { id: root, parent: null, children: [archive.messages[0].messageId], message: null };
  assert.deepEqual(restored, original.mapping, 'selected linear fixture is reconstructable without invented data');
  const reordered = { ...input, chatgptConversation: {
    ...original, mapping: Object.fromEntries(Object.entries(original.mapping).reverse())
  }};
  assert.deepEqual(normalizeChatGPTConversation(scope, reordered), archive, 'object key order never selects chronology');
  assert.equal(digest(normalizeChatGPTConversation(scope, input)), digest(archive));
  const packet = prepareConversationExtraction(scope, archive, [last, first]);
  assert.equal(packet.authority, 'untrusted-transcript');
  assert.deepEqual(packet.messages.map(m => m.messageId), [first, last]);
  assert.equal(packet.archiveSha256, digest(archive));
  assert.equal(prepareConversationExtraction(scope, normalizeChatGPTConversation(scope, reordered), [last, first]).sha256, packet.sha256);
});

test('strict projected source rejects branch ambiguity, malformed identities, non-text metadata, unsupported precision and scope', () => {
  const bad = [
    c => { c.current_node = first; },
    c => { c.current_node = 'fixture-message-absent'; },
    c => { c.current_node = root; },
    c => { c.conversation_id = 'abc-def-ordinary-id'; },
    c => { c.mapping[root].children = [first, last]; },
    c => { c.mapping[root].children = [first, first]; },
    c => { c.mapping[first].children = [first]; },
    c => { c.mapping[first].children = []; },
    c => { c.mapping[first].children = ['fixture-message-absent']; },
    c => { c.mapping[last].parent = root; },
    c => { c.mapping[last].id = first; },
    c => { c.mapping[last].message.id = first; },
    c => { c.mapping[last].message.id = 'fixture-message-other'; },
    c => { c.mapping[last].message = null; },
    c => { c.mapping[root].message = c.mapping[first].message; },
    c => { c.mapping[last].parent = null; },
    c => { delete c.mapping[last]; },
    c => { delete c.mapping[root]; },
    c => { delete c.mapping[first].children; },
    c => { delete c.mapping[first].message.create_time; },
    c => { delete c.mapping[first].message.author.role; },
    c => { c.mapping[first].message.author.role = 'system'; },
    c => { c.mapping[first].message.author.role = 'tool'; },
    c => { c.mapping[first].message.author.role = 'unknown'; },
    c => { c.mapping[first].message.metadata = { is_visually_hidden_from_conversation: true }; },
    c => { c.mapping[first].message.content.content_type = 'multimodal_text'; },
    c => { c.mapping[first].message.content.parts.push('fixture: another part'); },
    c => { c.mapping[first].message.content.parts = [{ content_type: 'image_asset_pointer' }]; },
    c => { c.mapping[first].message.content.parts = []; },
    c => { const a = Array(1); a.other = 'fixture: fake part'; c.mapping[first].message.content.parts = a; },
    c => { const a = Array(1); a.other = last; c.mapping[last].children = a; },
    c => { c.mapping[first].message.create_time = 1769818500.1234; },
    c => { c.mapping[first].message.create_time = '1769818500'; },
    c => { c.mapping[first].message.create_time = 1e20; },
    c => { c.mapping[first].message.create_time = -0; },
    c => { c.mapping[first].message.create_time = NaN; },
    c => { c.mapping[first].message.create_time = Date.parse('1800-01-01T00:00:00Z') / 1000; },
    c => { c.title = 'fixture: title outside the supported projection'; },
    c => { c.mapping = []; },
    c => { for (let i=0; i<64; i++) c.mapping['fixture-message-extra-' + i] = {}; }
  ];
  for (const mutate of bad) {
    const input = request();
    mutate(input.chatgptConversation);
    reject(() => normalizeChatGPTConversation(scope, input));
  }
  for (const badText of ['unqualified text', 'fixture: password field', 'fixture: two\nlines']) {
    const input = request();
    input.chatgptConversation.mapping[first].message.content.parts[0] = badText;
    reject(() => normalizeChatGPTConversation(scope, input), 'PASS_SYNTHETIC_ONLY');
  }
  for (const input of [
    { ...request(), chatgptConversation: fixtureExport() },
    { ...request(), sourceId: 'foreign-source' },
    { ...request(), transcript: 'fixture: unsupported input mix' },
    { ...request(), ownerId: owner }
  ]) reject(() => normalizeChatGPTConversation(scope, input));
  reject(() => normalizeChatGPTConversation({ ...scope, mode: 'real' }, request()), 'PASS_SCOPE_DENIED');
  reject(() => normalizeChatGPTConversation({ ...scope, members: [] }, request()), 'PASS_SCOPE_DENIED');
});

test('actual cold CLI selection stays read-only; existing extraction and confirmation preserve evidence and deletion protection', t => {
  const dir = join(workspace(t), 'vault');
  const call = (command, data, subject = owner, raw = false) => spawnSync(process.execPath, [
    resolve('src/cli.mjs'), '--synthetic', '--vault', dir, '--owner', subject, command
  ], { input: data === undefined ? '' : raw ? data : JSON.stringify(data), encoding: 'utf8', timeout: 10000 });
  const ok = (command, data) => {
    const r = call(command, data);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    return JSON.parse(r.stdout);
  };
  const denied = (command, data, code, subject = owner, raw = false) => {
    const r = call(command, data, subject, raw);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.deepEqual(JSON.parse(r.stderr), { schemaVersion: 'fundlix-pass-error@1', code });
  };
  ok('init', { members: [member, other] });
  ok('create', newRequest(0, 'other-member', memory('fixture: unrelated saved memory', other)));
  const before = snapshot(dir), counters = ok('verify');
  const input = { members: [member], ...request() };
  const archive = ok('normalize-conversation', input);
  assert.deepEqual(archive, normalizeChatGPTConversation(scope, request()));
  assert.deepEqual(ok('normalize-conversation', input), archive);
  assert.doesNotMatch(canonical(archive), /unrelated imaginary garden|unrelated saved memory/u);
  denied('normalize-conversation', { ...input, members: ['fixture-member-unbound'] }, 'PASS_SCOPE_DENIED');
  denied('normalize-conversation', input, 'PASS_SCOPE_DENIED', 'fixture-owner-foreign');
  denied('normalize-conversation', { ...input, transcript: 'fixture: do not choose automatically' }, 'PASS_CONVERSATION_INVALID');
  denied('normalize-conversation', { ...input, chatgptConversation: fixtureExport() }, 'PASS_CONVERSATION_INVALID');
  denied('normalize-conversation', JSON.stringify(input).replace('"current_node":', '"current_node":"fixture-message-other","current_node":'), 'PASS_INVALID_JSON', owner, true);
  const selection = { members: [member], archive, selectedMessageIds: [first] };
  const packet = ok('prepare-extraction', selection);
  assert.equal(packet.authority, 'untrusted-transcript');
  assert.equal(packet.messages.length, 1);
  assert.doesNotMatch(canonical(packet), /You prefer dewdrop tea|unrelated/u);
  const proposal = {
    schemaVersion: 'fundlix-pass-extraction-proposals@1', packetSha256: packet.sha256,
    proposals: [{
      candidateId: 'fixture-candidate-tea', memberId: member, category: 'preference',
      assertion: 'explicit', text: 'fixture: prefers dewdrop tea',
      evidenceMessageId: first, timeReference: 'absolute'
    }]
  };
  const previewInput = { ...selection, extraction: proposal };
  const preview = ok('preview-extraction', previewInput);
  assert.equal(preview.rows[0].confidence, 'unverified');
  assert.equal(preview.rows[0].status, 'review-required');
  assert.equal(preview.rows[0].evidence.sentAt, '2026-01-31T00:15:00.123Z');
  assert.equal(preview.rows[0].evidence.asOf, '2026-01-31');
  assert.deepEqual(snapshot(dir), before);
  assert.deepEqual(ok('verify'), counters);
  const commit = {
    ...previewInput, selectedCandidateIds: ['fixture-candidate-tea'],
    previewSha256: preview.sha256, operationId: 'confirm-extraction', expectedGeneration: 1
  };
  const receipt = ok('commit-extraction', commit);
  assert.deepEqual(ok('receipt', { operationId: commit.operationId }), receipt);
  const record = ok('read', read(receipt.changes[0].recordId));
  assert.equal(record.provenance.evidenceSha256, digest(preview.rows[0].evidence));
  assert.equal(record.value.confidence, 'unverified');
  const briefing = (r) => ({
    memberId: member, records: [{ recordId: r.recordId, expectedSha256: r.sha256 }], format: 'json'
  });
  denied('briefing', briefing(record), 'PASS_BRIEFING_INELIGIBLE');
  const review = {
    operationId: 'self-report', expectedGeneration: 2, recordId: record.recordId,
    memberId: member, expectedSha256: record.sha256, confirmation: 'self-reported'
  };
  const reviewed = ok('review-memory', review);
  const latest = ok('read', read(record.recordId));
  assert.equal(latest.sha256, reviewed.changes[0].sha256);
  assert.deepEqual(latest.provenance, record.provenance);
  assert.equal(ok('briefing', briefing(latest)).records[0].value.confidence, 'self-reported');
  denied('rollback-extraction', {
    operationId: 'stale-original-rollback', expectedGeneration: 3,
    originalRequest: commit, recordIds: [record.recordId]
  }, 'PASS_RECORD_CONFLICT');
  ok('delete', {
    operationId: 'explicit-delete', expectedGeneration: 3, memberId: member,
    recordId: latest.recordId, expectedSha256: latest.sha256
  });
  const afterDeletion = snapshot(dir), deletedCounters = ok('verify');
  assert.deepEqual(ok('commit-extraction', commit), receipt, 'old receipt does not revive the memory');
  const freshPreview = ok('preview-extraction', previewInput);
  denied('commit-extraction', {
    ...commit, operationId: 'new-repeat', expectedGeneration: 4, previewSha256: freshPreview.sha256
  }, 'PASS_EXTRACTION_CONFLICT');
  assert.deepEqual(snapshot(dir), afterDeletion);
  assert.deepEqual(ok('verify'), deletedCounters);
  assert.equal(ok('read', read(record.recordId)).status, 'deleted');
  assert.deepEqual(ok('read', read(record.recordId, member, 1)), record);
});
