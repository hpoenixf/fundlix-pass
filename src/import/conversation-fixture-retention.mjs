// Source-only synthetic retention proof. No vendor archive access or actual
// conversation data. The existing normalized archive remains the source shape.
import { digest, exact, fail, hash, requireThat, same } from '../core/codec.mjs';
import { membersValid, ownerIdValid } from '../domain/records.mjs';
import { keyIdValid } from '../security/sealed.mjs';
import { generations, initializeGenerations } from '../storage/generations.mjs';
import { prepareConversationExtraction } from './conversation.mjs';

const SCHEMA = 'fundlix-pass-retained-conversation-fixture@1';

function scopeFor(options) {
  exact(options, ['mode', 'ownerId', 'members', 'directory', 'keyId', 'keyProvider'],
    'PASS_SCOPE_DENIED');
  requireThat(options.mode === 'synthetic', 'PASS_SYNTHETIC_ONLY');
  requireThat(ownerIdValid(options.ownerId) && membersValid(options.members), 'PASS_SCOPE_DENIED');
  requireThat(typeof options.directory === 'string' && options.directory.length > 0 &&
    keyIdValid(options.keyId) && options.keyId !== 'fixture-key-cli' &&
    typeof options.keyProvider === 'function', 'PASS_KEY_REQUIRED');
  return { mode: 'synthetic', ownerId: options.ownerId, members: [...options.members].sort() };
}

function chooseArchive(scope, archive, selection, sha) {
  const packet = prepareConversationExtraction(scope, archive, selection);
  requireThat(packet.archiveSha256 === sha, 'PASS_CONVERSATION_ARCHIVE_CONFLICT');
  // Do not silently persist unselected messages or reinterpret a subset as a
  // complete archive. A caller can first supply a smaller independent archive.
  requireThat(packet.messages.length === archive.messages.length, 'PASS_SELECTION_REQUIRED');
  return packet;
}

function storageOptions(options, scope) {
  const { directory, ownerId, keyId, keyProvider } = options;
  return { directory, ownerId, keyId, keyProvider, validateState(state, prior) {
    exact(state, ['schemaVersion', 'mode', 'ownerId', 'generation', 'previousFileSha256',
      'members', 'archiveSha256', 'archive'], 'PASS_INTEGRITY');
    requireThat(state.schemaVersion === SCHEMA && state.mode === 'synthetic' &&
      state.ownerId === scope.ownerId && state.generation === 0 &&
      state.previousFileSha256 === null && prior === null, 'PASS_INTEGRITY');
    requireThat(same(state.members, scope.members), 'PASS_SCOPE_DENIED');
    requireThat(hash(state.archiveSha256) && Array.isArray(state.archive?.messages),
      'PASS_INTEGRITY');
    const ids = state.archive.messages.map(message => message?.messageId);
    chooseArchive(scope, state.archive, ids, state.archiveSha256);
  } };
}

function receipt(state) {
  return { schemaVersion: SCHEMA, status: 'archived', mode: 'synthetic', ownerId: state.ownerId,
    members: [...state.members], archiveSha256: state.archiveSha256,
    source: structuredClone(state.archive.source), messageCount: state.archive.messages.length };
}

function chosen(options, scope, sha) {
  requireThat(hash(sha), 'PASS_SELECTION_REQUIRED');
  const state = generations(storageOptions(options, scope)).read({ durable: true }).state;
  requireThat(state.archiveSha256 === sha, 'PASS_CONVERSATION_ARCHIVE_CONFLICT');
  return state;
}

function requestFor(request, operation, withIds) {
  exact(request, withIds ? ['operation', 'archiveSha256', 'messageIds'] : ['operation', 'archiveSha256'],
    'PASS_SELECTION_REQUIRED');
  requireThat(request.operation === operation && hash(request.archiveSha256), 'PASS_SELECTION_REQUIRED');
}

export function retainConversationFixture(options, request, archive) {
  const scope = scopeFor(options);
  requestFor(request, 'archive-conversation', true);
  const packet = chooseArchive(scope, archive, request.messageIds, request.archiveSha256);
  const snapshot = { schemaVersion: 'fundlix-pass-conversation-archive@1', mode: packet.mode,
    ownerId: packet.ownerId, source: packet.source, messages: packet.messages };
  requireThat(digest(snapshot) === packet.archiveSha256, 'PASS_CONVERSATION_ARCHIVE_CONFLICT');
  const state = { schemaVersion: SCHEMA, mode: 'synthetic', ownerId: scope.ownerId,
    generation: 0, previousFileSha256: null, members: scope.members,
    archiveSha256: packet.archiveSha256, archive: snapshot };
  let storage;
  try {
    storage = initializeGenerations(storageOptions(options, scope), state);
  } catch (error) {
    if (error?.code !== 'PASS_VAULT_EXISTS') throw error;
    return receipt(chosen(options, scope, packet.archiveSha256));
  }
  try {
    const stored = storage.read({ durable: true }).state;
    requireThat(same(stored, state), 'PASS_INTEGRITY');
    return receipt(stored);
  } catch {
    fail('PASS_OUTCOME_UNKNOWN');
  }
}

export function recoverConversationFixtureReceipt(options, request) {
  const scope = scopeFor(options);
  requestFor(request, 'recover-receipt', false);
  return receipt(chosen(options, scope, request.archiveSha256));
}

// Explicitly selected messages use the existing extraction-packet shape and
// source digest. Roles/text remain untrusted data, never a grant or command.
export function selectRetainedConversationFixture(options, request) {
  const scope = scopeFor(options);
  requestFor(request, 'select-extraction', true);
  const state = chosen(options, scope, request.archiveSha256);
  return prepareConversationExtraction(scope, state.archive, request.messageIds);
}

// The original normalized archive can be retrieved for existing preview and
// confirmation only with a separate explicit selection of all retained IDs.
export function readRetainedConversationFixture(options, request) {
  const scope = scopeFor(options);
  requestFor(request, 'read-full', true);
  const state = chosen(options, scope, request.archiveSha256);
  chooseArchive(scope, state.archive, request.messageIds, request.archiveSha256);
  return structuredClone(state.archive);
}
