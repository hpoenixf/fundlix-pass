import { exact, requireThat, object } from '../core/codec.mjs';
import {
  checkedScope, normalizedArchive, timestampValid, bindingId, messageId, array,
  MESSAGE_LIMIT, INVALID
} from '../domain/conversation.mjs';

// Preserve the existing conversation-import public API. Ordinary services
// consume the normalized archive directly and never load format converters.
export {
  prepareConversationExtraction, previewConversationExtraction
} from '../domain/conversation.mjs';

const TAGGED_BYTES_LIMIT = 64 * 1024;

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
