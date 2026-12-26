import { digest, exact, hash, integer, requireThat, same } from '../core/codec.mjs';
import {
  MODE, MAX_VERSIONS, ownerIdValid, membersValid, fixtureTextValid,
  validateInput, validateHistory
} from '../domain/records.mjs';

const DOCUMENT = 'fundlix-pass-fixture-document@1';
const EXTRACTION = 'fundlix-pass-financial-extraction@1';
const PREVIEW = 'fundlix-pass-financial-preview@1';
const INVALID = 'PASS_DOCUMENT_INVALID';
const ROW_TYPES = ['contribution', 'interest', 'fee', 'policy',
  'holding-snapshot', 'transaction', 'valuation', 'withdrawal'];
const LEDGER_TYPES = { contribution: 'principal', interest: 'interest', fee: 'expense' };
const array = (v, max, min = 0) => Array.isArray(v) && v.length >= min &&
  v.length <= max && Object.keys(v).length === v.length;
const day = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(v) &&
  v >= '1900-01-01' && v <= '2300-12-31' && Number.isFinite(Date.parse(v + 'T00:00:00Z')) &&
  new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;

function checkedScope(scope) {
  exact(scope, ['mode', 'ownerId', 'members'], 'PASS_SCOPE_DENIED');
  requireThat(scope.mode === MODE && ownerIdValid(scope.ownerId) && membersValid(scope.members),
    'PASS_SCOPE_DENIED');
  return { mode: MODE, ownerId: scope.ownerId, members: [...scope.members].sort() };
}

// The only supplied document is a bounded invented page transcript. Its digest
// authenticates these exact canonical fixture pages, not a real PDF or issuer.
function checkedDocument(doc, scope) {
  exact(doc, ['schemaVersion', 'mode', 'ownerId', 'sourceType', 'asOf', 'pages', 'contentSha256'], INVALID);
  requireThat(doc.schemaVersion === DOCUMENT && doc.mode === MODE, 'PASS_SYNTHETIC_ONLY');
  requireThat(doc.ownerId === scope.ownerId, 'PASS_SCOPE_DENIED');
  requireThat(['investment-statement', 'insurance-policy'].includes(doc.sourceType) &&
    day(doc.asOf) && array(doc.pages, 8, 1) && hash(doc.contentSha256), INVALID);
  for (const [i, page] of doc.pages.entries()) {
    exact(page, ['page', 'lines'], INVALID);
    requireThat(page.page === i + 1 && array(page.lines, 32, 1), INVALID);
    requireThat([...page.lines].every(fixtureTextValid), 'PASS_SYNTHETIC_ONLY');
  }
  requireThat(digest(doc.pages) === doc.contentSha256, 'PASS_DOCUMENT_INTEGRITY');
}

function checkedRecords(current, scope) {
  exact(current, ['generation', 'records'], INVALID);
  requireThat(integer(current.generation, 0, Number.MAX_SAFE_INTEGER) &&
    array(current.records, MAX_VERSIONS), INVALID);
  const heads = validateHistory(current.records, scope.ownerId, scope.members);
  requireThat(current.records.every((r) => ['ledger', 'policy'].includes(r.kind)), INVALID);
  return [...heads.values()];
}

// Take an actual bounded financial snapshot using the original service. Include
// original revisions to recognize a source even after editing or deletion.
export function readFinancialDocumentState(pass, scope) {
  const binding = checkedScope(scope);
  const before = pass.verify();
  requireThat(before.mode === MODE && before.ownerId === binding.ownerId, 'PASS_SCOPE_DENIED');
  const recordIds = ['ledger', 'policy'].flatMap((kind) =>
    pass.list({ members: binding.members, kind, includeDeleted: true }).map((r) => r.recordId));
  const records = recordIds.length
    ? pass.exportRecords({ members: binding.members, recordIds }).records : [];
  const after = pass.verify();
  requireThat(after.ownerId === before.ownerId && after.mode === before.mode &&
    after.generation === before.generation, 'PASS_GENERATION_CONFLICT');
  const current = { generation: before.generation, records };
  checkedRecords(current, binding);
  return current;
}

// Unsupported observations are explicitly visible, not incorrectly converted to
// an income, expense, holding, return or insurance term.
function recordInput(row, doc, evidence, scope) {
  if (row.certainty !== 'stated' || !(Object.hasOwn(LEDGER_TYPES, row.type) || row.type === 'policy')) {
    requireThat(row.value === null, INVALID);
    return null;
  }
  const provenance = { source: 'synthetic-fixture', asOf: doc.asOf, evidenceSha256: evidence.anchorSha256 };
  let kind, value;
  if (row.type === 'policy') {
    kind = 'policy';
    exact(row.value, ['policyType', 'currency', 'coverageMinor', 'premiumMinor', 'frequency',
      'coverageFrom', 'coverageThrough', 'renewalOn'], INVALID);
    value = { ...row.value, documentSha256: doc.contentSha256 };
  } else {
    kind = 'ledger';
    exact(row.value, ['currency', 'amountMinor', 'occurredOn'], INVALID);
    requireThat(typeof row.value.occurredOn === 'string', INVALID);
    value = { entryType: LEDGER_TYPES[row.type], ...row.value, period: row.value.occurredOn.slice(0, 7) };
  }
  return validateInput({ kind, memberId: row.memberId, provenance, value }, scope.members);
}

function comparable(input, other) {
  if (!input || !other || input.kind !== other.kind || input.memberId !== other.memberId) return false;
  const omitDocument = ({ documentSha256: _, ...value }) => value;
  return same(omitDocument(input.value), omitDocument(other.value));
}

function plan(scope, doc, extraction, current) {
  const binding = checkedScope(scope);
  checkedDocument(doc, binding);
  const heads = checkedRecords(current, binding);
  exact(extraction, ['schemaVersion', 'contentSha256', 'rows'], INVALID);
  requireThat(extraction.schemaVersion === EXTRACTION && extraction.contentSha256 === doc.contentSha256 &&
    array(extraction.rows, 32, 1), INVALID);
  const ids = new Set(), anchors = new Set();
  const proposals = extraction.rows.map((row) => {
    exact(row, ['candidateId', 'memberId', 'page', 'line', 'certainty', 'type', 'value'], INVALID);
    requireThat(binding.members.includes(row.memberId), 'PASS_SCOPE_DENIED');
    requireThat(typeof row.candidateId === 'string' &&
      /^fixture-candidate-[a-z0-9][a-z0-9-]{0,39}$/u.test(row.candidateId) &&
      fixtureTextValid('fixture: ' + row.candidateId.slice(18)) && !ids.has(row.candidateId) &&
      integer(row.page, 1, doc.pages.length) && integer(row.line, 1, doc.pages[row.page - 1].lines.length) &&
      ['stated', 'uncertain', 'missing'].includes(row.certainty) && ROW_TYPES.includes(row.type) &&
      (doc.sourceType === 'insurance-policy' ? row.type === 'policy' : row.type !== 'policy'), INVALID);
    ids.add(row.candidateId);
    // Stable for the original page line across repeated extraction, corrections,
    // and member/type reassignment. The record digest separately binds its value.
    const anchorSha256 = digest(['fundlix-pass-financial-anchor@1', binding.ownerId, doc.contentSha256, row.page, row.line]);
    requireThat(!anchors.has(anchorSha256), 'PASS_DOCUMENT_DUPLICATE_ANCHOR');
    anchors.add(anchorSha256);
    const evidence = { documentSha256: doc.contentSha256, page: row.page, line: row.line,
      lineSha256: digest(doc.pages[row.page - 1].lines[row.line - 1]), anchorSha256, asOf: doc.asOf };
    return { row, evidence, input: recordInput(row, doc, evidence, binding) };
  });
  const rows = proposals.map(({ row, evidence, input }) => {
    const originalIds = new Set(current.records.filter((record) =>
      record.provenance.evidenceSha256 === evidence.anchorSha256).map((record) => record.recordId));
    const originals = heads.filter((record) => originalIds.has(record.recordId));
    const overlaps = input ? heads.filter((record) => record.status === 'active' &&
      record.provenance.evidenceSha256 !== evidence.anchorSha256 && comparable(input, record)) : [];
    const siblings = input ? proposals.filter((other) => other.row.candidateId !== row.candidateId &&
      comparable(input, other.input)) : [];
    const original = originals[0];
    const status = !input
      ? (row.certainty === 'stated' ? 'unsupported-record' : 'uncertain-source')
      : originals.length > 1 ? 'source-conflict'
      : original?.status === 'deleted' ? 'deleted-source'
      : original ? (original.memberId === input.memberId && original.kind === input.kind &&
          same(original.value, input.value) && same(original.provenance, input.provenance)
          ? 'already-current' : 'source-conflict')
      : overlaps.length || siblings.length ? 'comparison-required' : 'review-required';
    return { candidateId: row.candidateId, memberId: row.memberId, type: row.type,
      certainty: row.certainty, status, confidence: 'unverified', evidence,
      value: input?.value ?? null,
      comparisons: [...originals, ...overlaps].map((record) => ({
        recordId: record.recordId, revision: record.revision, sha256: record.sha256
      })),
      siblingCandidates: siblings.map((other) => other.row.candidateId) };
  });
  const body = { schemaVersion: PREVIEW, ...binding, status: 'preview-only',
    sourceType: doc.sourceType, documentSha256: doc.contentSha256, asOf: doc.asOf,
    expectedGeneration: current.generation, rows };
  return { preview: { ...body, sha256: digest(body) }, proposals };
}

export function previewFinancialDocument(scope, document, extraction, current) {
  return structuredClone(plan(scope, document, extraction, current).preview);
}

// Selection of an exact reviewed preview only prepares the original create
// request. It does not write; the caller supplies the existing operationId and
// invokes Pass.create under its usual generation/receipt contract.
export function prepareFinancialDocumentCreate(scope, document, extraction, current, approval) {
  exact(approval, ['previewSha256', 'candidateId'], 'PASS_SELECTION_REQUIRED');
  const { preview, proposals } = plan(scope, document, extraction, current);
  requireThat(hash(approval.previewSha256) && approval.previewSha256 === preview.sha256,
    'PASS_PREVIEW_CHANGED');
  const selected = preview.rows.find((row) => row.candidateId === approval.candidateId);
  requireThat(selected?.status === 'review-required', 'PASS_DOCUMENT_REVIEW_REQUIRED');
  const input = proposals.find((proposal) => proposal.row.candidateId === approval.candidateId).input;
  return structuredClone({ expectedGeneration: preview.expectedGeneration, input });
}

// Plain-data projection for an owner-selected current record, not a portable
// record, historical read, public link or transfer permission.
export function selectFinancialSummary(pass, scope, approval) {
  const binding = checkedScope(scope);
  exact(approval, ['recordId', 'memberId', 'expectedSha256', 'fields'], 'PASS_SELECTION_REQUIRED');
  requireThat(binding.members.includes(approval.memberId), 'PASS_SCOPE_DENIED');
  const state = pass.verify();
  requireThat(state.mode === MODE && state.ownerId === binding.ownerId, 'PASS_SCOPE_DENIED');
  const fields = approval.fields;
  requireThat(hash(approval.expectedSha256) && array(fields, 5, 1) &&
    [...fields].every((f) => typeof f === 'string') && new Set(fields).size === fields.length,
    'PASS_SELECTION_REQUIRED');
  const record = pass.read({ recordId: approval.recordId, memberId: approval.memberId, revision: null });
  requireThat(record.status === 'active' && record.sha256 === approval.expectedSha256,
    'PASS_RECORD_CONFLICT');
  requireThat(['ledger', 'policy'].includes(record.kind), 'PASS_SELECTION_REQUIRED');
  const v = record.value;
  const project = record.kind === 'ledger' ? {
    entryType: () => v.entryType,
    amount: () => ({ minor: v.amountMinor, currency: v.currency }),
    occurredOn: () => v.occurredOn
  } : {
    policyType: () => v.policyType,
    coverage: () => ({ minor: v.coverageMinor, currency: v.currency }),
    premium: () => ({ minor: v.premiumMinor, currency: v.currency, frequency: v.frequency }),
    coveragePeriod: () => ({ from: v.coverageFrom, through: v.coverageThrough }),
    renewalOn: () => v.renewalOn
  };
  requireThat(fields.every((f) => Object.hasOwn(project, f)), 'PASS_SELECTION_REQUIRED');
  return { mode: MODE, kind: record.kind,
    fields: Object.fromEntries(fields.map((f) => [f, project[f]()])) };
}
