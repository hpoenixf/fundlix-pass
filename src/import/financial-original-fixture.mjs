// Source-only single-document binary preservation experiment. Never accept
// personal/real financial originals. File framing is not a PDF or DLP validator.
import { exact, fail, hash, integer, requireThat, same, sha256 } from '../core/codec.mjs';
import { memberIdValid, ownerIdValid } from '../domain/records.mjs';
import { keyIdValid } from '../security/sealed.mjs';
import { generations, initializeGenerations } from '../storage/generations.mjs';

const SCHEMA = 'fundlix-pass-original-fixture@1';
const LOCATOR = 'fundlix-pass-original-fixture-locator@1';
const MAX_BYTES = 16 * 1024;
const FORMAT = 'application/pdf';
const SOURCE_TYPES = ['investment-statement', 'insurance-policy'];

function checkedOptions(options) {
  exact(options, ['mode', 'ownerId', 'memberId', 'directory', 'keyId', 'keyProvider'],
    'PASS_SCOPE_DENIED');
  requireThat(options.mode === 'synthetic', 'PASS_SYNTHETIC_ONLY');
  requireThat(ownerIdValid(options.ownerId) && memberIdValid(options.memberId), 'PASS_SCOPE_DENIED');
  requireThat(typeof options.directory === 'string' && options.directory.length > 0 &&
    keyIdValid(options.keyId) && options.keyId !== 'fixture-key-cli' &&
    typeof options.keyProvider === 'function', 'PASS_KEY_REQUIRED');
}

function checkedLocator(locator, options) {
  exact(locator, ['schemaVersion', 'mode', 'ownerId', 'memberId', 'sourceType',
    'mediaType', 'contentSha256', 'byteLength'], 'PASS_SELECTION_REQUIRED');
  requireThat(locator.schemaVersion === LOCATOR && locator.mode === 'synthetic' &&
    locator.ownerId === options.ownerId && locator.memberId === options.memberId, 'PASS_SCOPE_DENIED');
  requireThat(SOURCE_TYPES.includes(locator.sourceType) && locator.mediaType === FORMAT &&
    hash(locator.contentSha256) && integer(locator.byteLength, 1, MAX_BYTES), 'PASS_SELECTION_REQUIRED');
}

function selected(options, request, operation) {
  checkedOptions(options);
  exact(request, ['operation', 'locator'], 'PASS_SELECTION_REQUIRED');
  requireThat(request.operation === operation, 'PASS_SELECTION_REQUIRED');
  checkedLocator(request.locator, options);
  return { ...request.locator };
}

function checkedBytes(bytes, locator) {
  requireThat(bytes instanceof Uint8Array && bytes.byteLength === locator.byteLength,
    'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  const b = Buffer.from(bytes);
  try {
    requireThat(b.subarray(0, 5).equals(Buffer.from('%PDF-')) &&
      b.subarray(-6).equals(Buffer.from('%%EOF\n')), 'PASS_DOCUMENT_INVALID');
    requireThat(sha256(b) === locator.contentSha256, 'PASS_DOCUMENT_ARCHIVE_CONFLICT');
    return b;
  } catch (error) {
    b.fill(0);
    throw error;
  }
}

function payload(state) {
  requireThat(typeof state.bytesBase64 === 'string' &&
    state.bytesBase64.length <= Math.ceil(MAX_BYTES / 3) * 4, 'PASS_INTEGRITY');
  const bytes = Buffer.from(state.bytesBase64, 'base64');
  try {
    requireThat(bytes.toString('base64') === state.bytesBase64, 'PASS_INTEGRITY');
    return checkedBytes(bytes, state.locator);
  } finally {
    bytes.fill(0);
  }
}

function storageOptions(options) {
  const { directory, ownerId, memberId, keyId, keyProvider } = options;
  return { directory, ownerId, keyId, keyProvider, validateState(state, prior) {
    exact(state, ['schemaVersion', 'mode', 'ownerId', 'generation', 'previousFileSha256',
      'locator', 'bytesBase64'], 'PASS_INTEGRITY');
    requireThat(state.schemaVersion === SCHEMA && state.mode === 'synthetic' &&
      state.ownerId === ownerId && state.generation === 0 && state.previousFileSha256 === null &&
      prior === null, 'PASS_INTEGRITY');
    checkedLocator(state.locator, { ownerId, memberId });
    payload(state).fill(0); // Metadata validation does not need the decoded original.
  } };
}
const receipt = state => ({ schemaVersion: SCHEMA, status: 'archived', locator: state.locator });

function readSelected(options, locator) {
  const state = generations(storageOptions(options)).read({ durable: true }).state;
  requireThat(same(state.locator, locator), 'PASS_DOCUMENT_ARCHIVE_CONFLICT');
  return state;
}

// Directory is explicitly host-selected, independent from ordinary records.
// One immutable generation. Identical repeated input recovers the receipt.
export function archiveOriginalFixture(options, request, bytes) {
  const locator = selected(options, request, 'archive-original');
  const original = checkedBytes(bytes, locator);
  let state;
  try {
    state = { schemaVersion: SCHEMA, mode: 'synthetic', ownerId: options.ownerId,
      generation: 0, previousFileSha256: null, locator, bytesBase64: original.toString('base64') };
  } finally {
    original.fill(0);
  }
  let storage;
  try {
    storage = initializeGenerations(storageOptions(options), state);
  } catch (error) {
    if (error?.code !== 'PASS_VAULT_EXISTS') throw error;
    return receipt(readSelected(options, locator));
  }
  try {
    const actual = storage.read({ durable: true }).state;
    requireThat(same(actual, state), 'PASS_INTEGRITY');
    return receipt(actual);
  } catch {
    fail('PASS_OUTCOME_UNKNOWN');
  }
}

export function recoverOriginalFixtureReceipt(options, request) {
  return receipt(readSelected(options, selected(options, request, 'recover-receipt')));
}

// Explicit retrieval is a raw-byte export to the trusted caller, not a grant
// enforced across processes. No ordinary record/briefing/MCP calls this path.
export function readOriginalFixture(options, request) {
  return payload(readSelected(options, selected(options, request, 'read-original')));
}


// Source-only v2 composition helper. The existing v1 adapter always rejects
// append generations. V2 deliberately accepts just one metadata-only delta,
// capturing the original only from the same authenticated chain read.
export function originalFixtureAssociationStorageV2(options, locator, validateAssociation) {
  checkedOptions(options);
  checkedLocator(locator, options);
  const chosen = structuredClone(locator);
  const v1 = storageOptions(options);
  let original;
  const storage = generations({ ...v1, validateState(state, prior) {
    if (prior === null) {
      v1.validateState(state, prior);
      requireThat(same(state.locator, chosen), 'PASS_DOCUMENT_ARCHIVE_CONFLICT');
      original = state;
      return;
    }
    exact(state, ['schemaVersion', 'mode', 'ownerId', 'generation', 'previousFileSha256',
      'locator', 'packet', 'record', 'receiptSha256'], 'PASS_INTEGRITY');
    requireThat(state.schemaVersion === 'fundlix-pass-original-fixture-association@2' &&
      state.mode === 'synthetic' && state.ownerId === options.ownerId &&
      state.generation === 1 && prior.generation === 0 && hash(state.previousFileSha256) &&
      same(state.locator, chosen) && same(state.locator, prior.locator) &&
      hash(state.receiptSha256), 'PASS_INTEGRITY');
    validateAssociation(state);
  } });
  return {
    read() {
      original = null;
      try {
        const latest = storage.read({ durable: true });
        const authenticated = original;
        requireThat(authenticated !== null, 'PASS_INTEGRITY');
        return { latest, receipt: receipt(authenticated),
          readOriginal: () => payload(authenticated) };
      } finally {
        original = null;
      }
    },
    append: storage.append
  };
}
