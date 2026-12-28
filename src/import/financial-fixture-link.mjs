// Source-only proof: commit a digest of an explicit original/transcript
// selection in the existing atomic mutation receipt, not a new transaction.
import { digest, exact, fail, hash, integer, requireThat, same } from '../core/codec.mjs';
import { fixtureTextValid, memberIdValid, ownerIdValid, recordIdValid, validateInput } from '../domain/records.mjs';
import {
  previewFinancialDocument, readFinancialDocumentState, prepareFinancialDocumentCreate
} from './financial-document.mjs';
import { recoverOriginalFixtureReceipt, originalFixtureAssociationStorageV2 } from './financial-original-fixture.mjs';

const REVIEW = 'fundlix-pass-fixture-original-review@1';

function originalReceipt(archive, locator) {
  return recoverOriginalFixtureReceipt(archive, { operation: 'recover-receipt', locator });
}

function draft(pass, archive, scope, document, extraction, locator, candidateId) {
  const current = readFinancialDocumentState(pass, scope);
  const preview = previewFinancialDocument(scope, document, extraction, current);
  requireThat(preview.ownerId === locator?.ownerId && preview.sourceType === locator?.sourceType,
    'PASS_SCOPE_DENIED');
  const chosen = preview.rows.find(row => row.candidateId === candidateId);
  requireThat(chosen?.memberId === locator.memberId, 'PASS_SCOPE_DENIED');
  const prepared = prepareFinancialDocumentCreate(scope, document, extraction, current,
    { previewSha256: preview.sha256, candidateId });
  originalReceipt(archive, locator);
  const review = {
    schemaVersion: REVIEW,
    mode: 'synthetic',
    locator: structuredClone(locator),
    transcriptSha256: preview.documentSha256,
    candidateId,
    evidence: chosen.evidence,
    previewSha256: preview.sha256,
    expectedGeneration: prepared.expectedGeneration,
    inputSha256: digest(prepared.input)
  };
  return { review, reviewSha256: digest(review), input: prepared.input };
}

// Returns only the selected fact and metadata for a deliberate synthetic
// review; no raw bytes or transcript text are returned.
export function previewOriginalFixtureLink(pass, archive, scope, document, extraction, locator, candidateId) {
  return draft(pass, archive, scope, document, extraction, locator, candidateId);
}

export function prepareConfirmedOriginalFixtureLink(pass, archive, scope, document, extraction,
  locator, candidateId, confirmation) {
  exact(confirmation, ['reviewSha256'], 'PASS_SELECTION_REQUIRED');
  const packet = draft(pass, archive, scope, document, extraction, locator, candidateId);
  requireThat(confirmation.reviewSha256 === packet.reviewSha256, 'PASS_PREVIEW_CHANGED');
  // Preserve the existing source anchor in input.provenance for duplicate
  // detection. The full review digest fits the core's 64-char operationId and
  // is committed inside its receipt in the same generation as the fact.
  return {
    packet,
    request: { operationId: packet.reviewSha256, expectedGeneration: packet.review.expectedGeneration,
      input: packet.input }
  };
}

// Explicitly verify the caller-retained confirmed packet against both stores.
// Missing archive/receipt or changed current revision never yields a link.
// This proves digest/record correspondence, NOT truth, OCR or user identity.
export function verifyOriginalFixtureLink(pass, archive, selection) {
  exact(selection, ['operation', 'packet'], 'PASS_SELECTION_REQUIRED');
  requireThat(selection.operation === 'verify-link', 'PASS_SELECTION_REQUIRED');
  return verifiedLink(pass, selection.packet, locator => originalReceipt(archive, locator)).link;
}

function checkedPacket(packet) {
  exact(packet, ['review', 'reviewSha256', 'input'], 'PASS_SELECTION_REQUIRED');
  const { review, reviewSha256, input } = packet;
  exact(review, ['schemaVersion', 'mode', 'locator', 'transcriptSha256', 'candidateId',
    'evidence', 'previewSha256', 'expectedGeneration', 'inputSha256'], 'PASS_LINK_INVALID');
  requireThat(review.schemaVersion === REVIEW && review.mode === 'synthetic' &&
    hash(reviewSha256) && digest(review) === reviewSha256 &&
    hash(review.transcriptSha256) && hash(review.previewSha256) &&
    integer(review.expectedGeneration, 0, Number.MAX_SAFE_INTEGER) &&
    digest(input) === review.inputSha256, 'PASS_LINK_INVALID');
  const { locator, evidence } = review;
  requireThat(ownerIdValid(locator?.ownerId) && memberIdValid(locator?.memberId), 'PASS_SCOPE_DENIED');
  validateInput(input, [locator.memberId]);
  exact(evidence, ['documentSha256','page','line','lineSha256','anchorSha256','asOf'], 'PASS_LINK_INVALID');
  requireThat(input.memberId === locator.memberId && evidence.documentSha256 === review.transcriptSha256 &&
    integer(evidence.page, 1, 8) && integer(evidence.line, 1, 32) && hash(evidence.lineSha256) &&
    evidence.anchorSha256 === digest(['fundlix-pass-financial-anchor@1', locator.ownerId,
      review.transcriptSha256, evidence.page, evidence.line]) &&
    input.provenance.evidenceSha256 === evidence.anchorSha256 && input.provenance.asOf === evidence.asOf &&
    (locator.sourceType === 'insurance-policy'
      ? input.kind === 'policy' && input.value.documentSha256 === review.transcriptSha256
      : locator.sourceType === 'investment-statement' && input.kind === 'ledger'), 'PASS_LINK_INVALID');
  return { review, reviewSha256, input, locator };
}

function verifiedLink(pass, packet, checkedOriginalReceipt) {
  const { review, reviewSha256, input, locator } = checkedPacket(packet);
  const state = pass.verify();
  requireThat(state.mode === 'synthetic' && state.ownerId === locator.ownerId, 'PASS_SCOPE_DENIED');
  checkedOriginalReceipt(locator);
  const request = { operationId: reviewSha256, expectedGeneration: review.expectedGeneration, input };
  const receipt = pass.receipt({ operationId: reviewSha256 });
  requireThat(receipt, 'PASS_LINK_UNKNOWN');
  requireThat(receipt.ownerId === locator.ownerId && receipt.requestSha256 === digest(['create', request]) &&
    receipt.generation === review.expectedGeneration + 1 && receipt.result === 'committed' &&
    receipt.changes.length === 1, 'PASS_LINK_INVALID');
  const change = receipt.changes[0];
  requireThat(change.kind === input.kind && change.memberId === locator.memberId &&
    change.revision === 1 && change.status === 'active', 'PASS_LINK_INVALID');
  const current = pass.read({ recordId: change.recordId, memberId: change.memberId, revision: null });
  requireThat(current.status === 'active' && current.revision === change.revision &&
    current.sha256 === change.sha256 && same(input, { kind: current.kind, memberId: current.memberId,
      provenance: current.provenance, value: current.value }), 'PASS_RECORD_CONFLICT');
  return { link: { schemaVersion: REVIEW, status: 'confirmed-fixture-link', reviewSha256, locator,
    transcriptSha256: review.transcriptSha256, candidateId: review.candidateId,
    record: change }, receipt };
}


const ASSOCIATION = 'fundlix-pass-original-fixture-association@2';

function associationState(state) {
  const { review, input, locator } = checkedPacket(state.packet);
  // V2 persists this packet. Admit the same bounded candidate identifier as
  // the original preview rather than arbitrary caller-supplied JSON.
  requireThat(typeof review.candidateId === 'string' &&
    /^fixture-candidate-[a-z0-9][a-z0-9-]{0,39}$/u.test(review.candidateId) &&
    fixtureTextValid('fixture: ' + review.candidateId.slice(18)), 'PASS_LINK_INVALID');
  const record = state.record;
  exact(record, ['recordId', 'memberId', 'kind', 'revision', 'sha256', 'status'], 'PASS_INTEGRITY');
  requireThat(same(locator, state.locator) && recordIdValid(record.recordId) &&
    record.memberId === locator.memberId && record.kind === input.kind &&
    record.revision === 1 && record.status === 'active' && hash(record.sha256), 'PASS_INTEGRITY');
}

function selectedV2(selection, operation, withPacket) {
  exact(selection, ['operation', 'locator', 'recordId', 'expectedSha256',
    ...(withPacket ? ['packet'] : [])], 'PASS_SELECTION_REQUIRED');
  requireThat(selection.operation === operation && recordIdValid(selection.recordId) &&
    hash(selection.expectedSha256), 'PASS_SELECTION_REQUIRED');
}

function selectedRecord(selection, result) {
  requireThat(result.link.record.recordId === selection.recordId &&
    result.link.record.sha256 === selection.expectedSha256, 'PASS_RECORD_CONFLICT');
}

function fromAuthenticatedOriginal(pass, packet, opened) {
  return verifiedLink(pass, packet, locator => {
    requireThat(same(opened.receipt.locator, locator), 'PASS_DOCUMENT_ARCHIVE_CONFLICT');
    return opened.receipt;
  });
}

function retainedLink(pass, opened, selection, expectedPacket) {
  const state = opened.latest.state;
  requireThat(state.generation === 1, 'PASS_LINK_UNKNOWN');
  if (expectedPacket !== undefined) requireThat(same(state.packet, expectedPacket), 'PASS_LINK_CONFLICT');
  const result = fromAuthenticatedOriginal(pass, state.packet, opened);
  requireThat(same(state.record, result.link.record) && state.receiptSha256 === digest(result.receipt),
    'PASS_LINK_INVALID');
  selectedRecord(selection, result);
  return result.link;
}

// Explicit source-only v2. The ordinary fact must already have a confirmed
// receipt; this is a second independent transaction in its original archive.
// A repeat may recover the exact association, never substitute another one.
export function retainOriginalFixtureLinkV2(pass, archive, selection) {
  selectedV2(selection, 'retain-link-v2', true);
  const storage = originalFixtureAssociationStorageV2(archive, selection.locator, associationState);
  const opened = storage.read();
  const packet = structuredClone(selection.packet);
  if (opened.latest.state.generation === 1)
    return retainedLink(pass, opened, selection, packet);
  const result = fromAuthenticatedOriginal(pass, packet, opened);
  selectedRecord(selection, result);
  const next = { schemaVersion: ASSOCIATION, mode: 'synthetic', ownerId: archive.ownerId,
    generation: 1, previousFileSha256: opened.latest.fileSha256,
    locator: structuredClone(selection.locator), packet, record: result.link.record,
    receiptSha256: digest(result.receipt) };
  try {
    storage.append(opened.latest, next);
  } catch (error) {
    if (error?.code !== 'PASS_GENERATION_CONFLICT') throw error;
    return retainedLink(pass, storage.read(), selection, packet);
  }
  try {
    return retainedLink(pass, storage.read(), selection, packet);
  } catch {
    fail('PASS_OUTCOME_UNKNOWN');
  }
}

export function recoverOriginalFixtureLinkV2(pass, archive, selection) {
  selectedV2(selection, 'recover-link-v2', false);
  const storage = originalFixtureAssociationStorageV2(archive, selection.locator, associationState);
  return retainedLink(pass, storage.read(), selection);
}

// Explicit raw retrieval from the independently authenticated generation zero.
// No region of the metadata delta is interpreted as or used to rebuild bytes.
export function readOriginalFixtureV2(archive, selection) {
  exact(selection, ['operation', 'locator'], 'PASS_SELECTION_REQUIRED');
  requireThat(selection.operation === 'read-original-v2', 'PASS_SELECTION_REQUIRED');
  const storage = originalFixtureAssociationStorageV2(archive, selection.locator, associationState);
  return storage.read().readOriginal();
}

// Explicit metadata-only receipt read for a selected v2 original. Link
// qualification against ordinary facts remains a separate operation above.
export function recoverOriginalFixtureReceiptV2(archive, selection) {
  exact(selection, ['operation', 'locator'], 'PASS_SELECTION_REQUIRED');
  requireThat(selection.operation === 'recover-receipt-v2', 'PASS_SELECTION_REQUIRED');
  const storage = originalFixtureAssociationStorageV2(archive, selection.locator, associationState);
  return structuredClone(storage.read().receipt);
}
