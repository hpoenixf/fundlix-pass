// Source-only proof: commit a digest of an explicit original/transcript
// selection in the existing atomic mutation receipt, not a new transaction.
import { digest, exact, hash, integer, requireThat, same } from '../core/codec.mjs';
import { memberIdValid, ownerIdValid, validateInput } from '../domain/records.mjs';
import {
  previewFinancialDocument, readFinancialDocumentState, prepareFinancialDocumentCreate
} from './financial-document.mjs';
import { recoverOriginalFixtureReceipt } from './financial-original-fixture.mjs';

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
  const packet = selection.packet;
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
  const state = pass.verify();
  requireThat(state.mode === 'synthetic' && state.ownerId === locator.ownerId, 'PASS_SCOPE_DENIED');
  originalReceipt(archive, locator);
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
  return { schemaVersion: REVIEW, status: 'confirmed-fixture-link', reviewSha256, locator,
    transcriptSha256: review.transcriptSha256, candidateId: review.candidateId,
    record: change };
}
