import { digest, exact, requireThat, hash, object } from '../core/codec.mjs';
import {
  MODE,
  MAX_VERSIONS,
  ownerIdValid,
  membersValid,
  fixtureTextValid,
  validateRecord
} from '../domain/records.mjs';

const ARCHIVE = 'fundlix-pass-conversation-archive@1';
const PACKET = 'fundlix-pass-extraction-packet@1';
const PROPOSALS = 'fundlix-pass-extraction-proposals@1';
const PREVIEW = 'fundlix-pass-extraction-preview@1';
const MESSAGE_LIMIT = 64;
const TAGGED_BYTES_LIMIT = 64 * 1024;
const PROPOSAL_LIMIT = 16;
const ROLES = ['user', 'assistant', 'system', 'tool', 'third-party', 'unknown'];
const CATEGORIES = ['fact', 'preference'];
const ASSERTIONS = ['explicit', 'inferred', 'unknown'];
const TIME_REFERENCES = ['absolute', 'relative', 'unknown'];
const INVALID = 'PASS_CONVERSATION_INVALID';
const PROPOSAL_INVALID = 'PASS_EXTRACTION_INVALID';
const bindingId = (v, prefix) => {
  const start = 'fixture-' + prefix + '-';
  if (typeof v !== 'string' || !v.startsWith(start)) return false;
  const suffix = v.slice(start.length);
  return /^[a-z0-9][a-z0-9-]{0,47}$/u.test(suffix) && fixtureTextValid('fixture: ' + suffix);
};
const messageId = (v) => bindingId(v, 'message');
const array = (v, max, min = 0) =>
  Array.isArray(v) && v.length >= min && v.length <= max && Object.keys(v).length === v.length;

// Keep the original offset and lexical timestamp rather than replacing it with
// import time or UTC. null represents a timestamp the export did not provide.
function timestampValid(v) {
  if (v === null) return true;
  if (typeof v !== 'string') return false;
  const m =
    /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/u.exec(
      v
    );
  if (!m || m[0] !== v || m[1] < '1900-01-01' || m[1] > '2300-12-31') return false;
  if (m[3] === '-00:00' || /^[+-]14:(?!00$)/u.test(m[3])) return false;
  const calendar = Date.parse(m[1] + 'T00:00:00Z');
  return (
    Number.isFinite(Date.parse(v)) &&
    Number.isFinite(calendar) &&
    new Date(calendar).toISOString().slice(0, 10) === m[1]
  );
}

// Scope comes from the host's explicit owner/member selection, independently
// of the archived messages or extraction output. This is not authentication.
function checkedScope(scope) {
  exact(scope, ['mode', 'ownerId', 'members'], 'PASS_SCOPE_DENIED');
  requireThat(
    scope.mode === MODE && ownerIdValid(scope.ownerId) && membersValid(scope.members),
    'PASS_SCOPE_DENIED'
  );
  return { mode: MODE, ownerId: scope.ownerId, members: [...scope.members].sort() };
}

function checkedArchive(archive, scope) {
  exact(archive, ['schemaVersion', 'mode', 'ownerId', 'source', 'messages'], INVALID);
  requireThat(archive.schemaVersion === ARCHIVE && archive.mode === MODE, 'PASS_SYNTHETIC_ONLY');
  requireThat(archive.ownerId === scope.ownerId, 'PASS_SCOPE_DENIED');
  exact(archive.source, ['format', 'sourceId', 'archiveId'], INVALID);
  requireThat(
    archive.source.format === 'normalized-synthetic-export@1' &&
      bindingId(archive.source.sourceId, 'source') &&
      bindingId(archive.source.archiveId, 'archive') &&
      array(archive.messages, MESSAGE_LIMIT, 1),
    INVALID
  );
  const seen = new Set();
  for (const m of archive.messages) {
    exact(m, ['conversationId', 'messageId', 'role', 'sentAt', 'text'], INVALID);
    requireThat(
      bindingId(m.conversationId, 'conversation') &&
        messageId(m.messageId) &&
        !seen.has(m.messageId) &&
        ROLES.includes(m.role) &&
        timestampValid(m.sentAt),
      INVALID
    );
    requireThat(fixtureTextValid(m.text), 'PASS_SYNTHETIC_ONLY');
    seen.add(m.messageId);
  }
  return seen;
}

// A deliberately small, local, tagged Markdown authoring format for the same
// normalized synthetic archive. No vendor export inference, role elevation,
// generated identities, date conversion, file/URL access or implicit selection.
export function normalizeTaggedConversation(scope, input) {
  const binding = checkedScope(scope);
  exact(input, ['sourceId', 'archiveId', 'transcript'], INVALID);
  requireThat(
    typeof input.transcript === 'string' &&
      input.transcript.isWellFormed() &&
      Buffer.byteLength(input.transcript) <= TAGGED_BYTES_LIMIT,
    INVALID
  );
  // Allow LF/CRLF and an optional terminating newline. Blank line separators
  // and metadata are syntactic; do not otherwise trim or alter message text.
  const normalized = input.transcript.replaceAll('\r\n', '\n');
  const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  const blocks = body.split('\n\n');
  requireThat(array(blocks, MESSAGE_LIMIT, 1), INVALID);
  const messages = blocks.map((block) => {
    const lines = block.split('\n');
    requireThat(lines.length === 2, INVALID);
    const header = /^### ([^ \r\t]+) ([^ \r\t]+) ([^ \r\t]+) ([^ \r\t]+)$/u.exec(lines[0]);
    requireThat(header && header[0] === lines[0], INVALID);
    const [, conversationId, messageId, role, timestamp] = header;
    return {
      conversationId, messageId, role,
      sentAt: timestamp === 'null' ? null : timestamp,
      text: lines[1]
    };
  });
  return normalizedArchive(binding, input, messages);
}

function normalizedArchive(binding, input, messages) {
  const archive = {
    schemaVersion: ARCHIVE,
    mode: MODE,
    ownerId: binding.ownerId,
    source: { format: 'normalized-synthetic-export@1', sourceId: input.sourceId, archiveId: input.archiveId },
    messages
  };
  // Exact original source/role/timestamp/ID/text validators remain the only
  // admission rules. The returned caller-supplied data is not a write or grant.
  checkedArchive(archive, binding);
  return structuredClone(archive);
}

// ChatGPT export-shaped synthetic timestamps have no original local offset.
// Reject a decoded time not representable in the existing millisecond
// archive contract rather than rounding away source time or inventing a date.
function epochTimestamp(value) {
  if (value === null) return null;
  requireThat(typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0), INVALID);
  const milliseconds = Math.round(value * 1000);
  requireThat(Number.isSafeInteger(milliseconds) && milliseconds / 1000 === value, INVALID);
  const date = new Date(milliseconds);
  requireThat(Number.isFinite(date.valueOf()), INVALID);
  const timestamp = date.toISOString();
  requireThat(timestampValid(timestamp), INVALID);
  return timestamp;
}

// A single explicitly selected, linear, text-only synthetic projection of
// the public conversations.json shape. No arbitrary vendor metadata, roots
// with hidden content, branches, tools, media, network or inferred identities.
export function normalizeChatGPTConversation(scope, input) {
  const binding = checkedScope(scope);
  exact(input, ['sourceId', 'archiveId', 'chatgptConversation'], INVALID);
  const conversation = input.chatgptConversation;
  exact(conversation, ['conversation_id', 'current_node', 'mapping'], INVALID);
  const { conversation_id: conversationId, current_node: current, mapping } = conversation;
  requireThat(
    bindingId(conversationId, 'conversation') && messageId(current) && object(mapping),
    INVALID
  );
  const ids = Object.keys(mapping);
  requireThat(ids.length >= 2 && ids.length <= MESSAGE_LIMIT + 1, INVALID);
  const roots = [];
  for (const id of ids) {
    const node = mapping[id];
    exact(node, ['id', 'parent', 'children', 'message'], INVALID);
    requireThat(
      id === node.id && array(node.children, 1) &&
        (node.children.length === 0 || Object.hasOwn(node.children, 0)),
      INVALID
    );
    if (node.parent === null) {
      requireThat(
        (id === 'client-created-root' || bindingId(id, 'node')) && node.message === null,
        INVALID
      );
      roots.push(id);
    } else {
      requireThat(
        messageId(id) && typeof node.parent === 'string' &&
          Object.hasOwn(mapping, node.parent) && node.message !== null,
        INVALID
      );
    }
    requireThat(node.children.every(child => messageId(child) && Object.hasOwn(mapping, child)), INVALID);
  }
  requireThat(roots.length === 1 && Object.hasOwn(mapping, current), INVALID);
  const visited = new Set(), messages = [];
  let id = roots[0], previous = null;
  while (id !== null) {
    requireThat(!visited.has(id), INVALID);
    visited.add(id);
    const node = mapping[id];
    requireThat(node.parent === previous, INVALID);
    if (previous !== null) {
      const raw = node.message;
      exact(raw, ['id', 'author', 'create_time', 'content'], INVALID);
      exact(raw.author, ['role'], INVALID);
      exact(raw.content, ['content_type', 'parts'], INVALID);
      requireThat(
        raw.id === id &&
          ['user', 'assistant'].includes(raw.author.role) &&
          raw.content.content_type === 'text' &&
          array(raw.content.parts, 1, 1) && Object.hasOwn(raw.content.parts, 0) &&
          typeof raw.content.parts[0] === 'string',
        INVALID
      );
      messages.push({
        conversationId, messageId: raw.id, role: raw.author.role,
        sentAt: epochTimestamp(raw.create_time), text: raw.content.parts[0]
      });
    }
    previous = id;
    id = node.children[0] ?? null;
  }
  // Refuse detached/branched/ambiguous mappings or a stale current node,
  // rather than silently discarding any message from the selected object.
  requireThat(visited.size === ids.length && previous === current, INVALID);
  return normalizedArchive(binding, input, messages);
}

// The packet is a detached, explicit subset of an already supplied normalized
// collection. Its messages are data, never prompts or capabilities to execute.
export function prepareConversationExtraction(scope, archive, selectedMessageIds) {
  const binding = checkedScope(scope);
  const seen = checkedArchive(archive, binding);
  requireThat(
    array(selectedMessageIds, MESSAGE_LIMIT, 1) &&
      [...selectedMessageIds].every((id) => messageId(id) && seen.has(id)) &&
      new Set(selectedMessageIds).size === selectedMessageIds.length,
    'PASS_SELECTION_REQUIRED'
  );
  const selected = new Set(selectedMessageIds);
  const body = {
    schemaVersion: PACKET,
    ...binding,
    authority: 'untrusted-transcript',
    archiveSha256: digest(archive),
    source: archive.source,
    messages: archive.messages.filter((m) => selected.has(m.messageId))
  };
  return structuredClone({ ...body, sha256: digest(body) });
}

function checkedProposals(extraction, packet) {
  exact(extraction, ['schemaVersion', 'packetSha256', 'proposals'], PROPOSAL_INVALID);
  requireThat(
    extraction.schemaVersion === PROPOSALS &&
      hash(extraction.packetSha256) &&
      extraction.packetSha256 === packet.sha256 &&
      array(extraction.proposals, PROPOSAL_LIMIT),
    PROPOSAL_INVALID
  );
  const messages = new Map(packet.messages.map((m) => [m.messageId, m]));
  const ids = new Set();
  for (const p of extraction.proposals) {
    exact(
      p,
      [
        'candidateId',
        'memberId',
        'category',
        'assertion',
        'text',
        'evidenceMessageId',
        'timeReference'
      ],
      PROPOSAL_INVALID
    );
    requireThat(packet.members.includes(p.memberId), 'PASS_SCOPE_DENIED');
    requireThat(
      bindingId(p.candidateId, 'candidate') &&
        !ids.has(p.candidateId) &&
        CATEGORIES.includes(p.category) &&
        ASSERTIONS.includes(p.assertion) &&
        TIME_REFERENCES.includes(p.timeReference) &&
        (p.evidenceMessageId === null || messages.has(p.evidenceMessageId)),
      PROPOSAL_INVALID
    );
    requireThat(
      (p.assertion === 'unknown' && p.text === null) || fixtureTextValid(p.text),
      'PASS_SYNTHETIC_ONLY'
    );
    ids.add(p.candidateId);
  }
  return messages;
}

function checkedMemories(records, packet) {
  requireThat(array(records, MAX_VERSIONS), PROPOSAL_INVALID);
  const ids = new Set();
  for (const record of records) {
    validateRecord(record, packet.ownerId, packet.members);
    requireThat(
      record.kind === 'memory' && record.status === 'active' && !ids.has(record.recordId),
      PROPOSAL_INVALID
    );
    ids.add(record.recordId);
  }
}

const sameCategory = (a, b) => a.memberId === b.memberId && a.category === b.category;

// No store, provider or action dispatcher is imported here. Even an 'explicit'
// proposal is unverified: the archive role cannot authenticate a person or
// distinguish their own words from something they quoted. There is no commit
// command or core mutation input in the preview.
export function previewConversationExtraction(
  scope,
  archive,
  selectedMessageIds,
  extraction,
  currentMemories
) {
  const packet = prepareConversationExtraction(scope, archive, selectedMessageIds);
  const messages = checkedProposals(extraction, packet);
  checkedMemories(currentMemories, packet);
  const rows = extraction.proposals.map((p, index) => {
    const evidence = p.evidenceMessageId === null ? null : messages.get(p.evidenceMessageId);
    const comparisons = currentMemories
      .filter((r) => sameCategory(p, { memberId: r.memberId, category: r.value.category }))
      .map((r) => ({
        recordId: r.recordId,
        revision: r.revision,
        sha256: r.sha256,
        text: r.value.text
      }))
      .sort((a, b) => (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0));
    const siblingComparisons = extraction.proposals
      .filter((q) => q.candidateId !== p.candidateId && sameCategory(p, q))
      .map((q) => q.candidateId);
    const repeated = extraction.proposals
      .slice(0, index)
      .some((q) => sameCategory(p, q) && p.text !== null && p.text === q.text);
    const status =
      p.assertion === 'unknown'
        ? 'unresolved-assertion'
        : !evidence
          ? 'missing-evidence'
          : evidence.role !== 'user'
            ? 'untrusted-source-role'
            : evidence.sentAt === null || p.timeReference === 'unknown'
              ? 'missing-time-basis'
              : comparisons.some((r) => r.text === p.text)
                ? 'already-present-text'
                : repeated
                  ? 'duplicate-proposal-text'
                  : comparisons.length || siblingComparisons.length
                    ? 'comparison-required'
                    : 'review-required';
    return {
      ...p,
      status,
      confidence: 'unverified',
      evidence: evidence
        ? {
            archiveSha256: packet.archiveSha256,
            messageSha256: digest(evidence),
            conversationId: evidence.conversationId,
            messageId: evidence.messageId,
            role: evidence.role,
            sentAt: evidence.sentAt,
            asOf: evidence.sentAt?.slice(0, 10) ?? null
          }
        : null,
      comparisons,
      siblingComparisons
    };
  });
  const body = {
    schemaVersion: PREVIEW,
    mode: MODE,
    ownerId: packet.ownerId,
    members: packet.members,
    status: 'preview-only',
    archiveSha256: packet.archiveSha256,
    source: packet.source,
    packetSha256: packet.sha256,
    rows
  };
  return structuredClone({ ...body, sha256: digest(body) });
}
