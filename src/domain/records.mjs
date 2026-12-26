import { canonical, digest, exact, hash, integer, requireThat, same } from '../core/codec.mjs';

export const RECORD_SCHEMA = 'fundlix-pass-record@1';
export const MODE = 'synthetic';
export const MAX_VERSIONS = 256;
export const MAX_MEMBERS = 16;
export const kinds = Object.freeze(['memory', 'ledger', 'policy', 'reference']);
export const ownerIdValid = (v) =>
  typeof v === 'string' && /^fixture-owner-[a-z0-9][a-z0-9-]{0,39}$/u.test(v);
export const memberIdValid = (v) =>
  typeof v === 'string' && /^fixture-member-[a-z0-9][a-z0-9-]{0,39}$/u.test(v);
export const recordIdValid = (v) =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(v);

const between = (value, allowed) => allowed.includes(value);
const date = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/u.test(v) &&
  v >= '1900-01-01' &&
  v <= '2300-12-31' &&
  Number.isFinite(Date.parse(v + 'T00:00:00Z')) &&
  new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const month = (v) =>
  typeof v === 'string' && /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(v) && v >= '1900-01' && v <= '2300-12';
const currency = (v) => between(v, ['CNY', 'USD', 'HKD']);
const amount = (v, zero = false) =>
  typeof v === 'string' && /^(?:0|[1-9]\d{0,14})$/u.test(v) && (zero || v !== '0');

export function membersValid(members) {
  return (
    Array.isArray(members) &&
    members.length >= 1 &&
    members.length <= MAX_MEMBERS &&
    Object.keys(members).length === members.length &&
    [...members].every(memberIdValid) &&
    new Set(members).size === members.length
  );
}

function provenanceValid(v) {
  exact(v, ['source', 'asOf', 'evidenceSha256']);
  requireThat(
    v.source === 'synthetic-fixture' &&
      date(v.asOf) &&
      (v.evidenceSha256 === null || hash(v.evidenceSha256)),
    'PASS_SYNTHETIC_ONLY'
  );
}

// A deliberately narrow demonstration text domain prevents common accidental
// secrets or real identifiers from entering test-mode ordinary memory. It is
// not a DLP classifier: the caller must use invented fixture data only.
export function fixtureTextValid(v) {
  return (
    typeof v === 'string' &&
    v.startsWith('fixture: ') &&
    v.length > 9 &&
    v === v.trim() &&
    v.isWellFormed() &&
    Buffer.byteLength(v) <= 512 &&
    !/[\p{Cc}\p{Cf}@<>]|https?:|\d{7,}|[a-z0-9_-]{24}|password|secret|credential|passcode|api.?key|token|private.?key|seed phrase|bearer|银行卡|证件|账号|身份证|密码|密钥|验证码|私钥|助记词/iu.test(
      v
    )
  );
}
// Only reserved, canonical fixture links are admitted: no userinfo, query,
// fragment, private host or percent-encoded path. This is not a DLP classifier.
// Broader real URLs require independent real-data qualification.
function referenceUrlValid(v) {
  if (typeof v !== 'string') return false;
  const m = /^https?:\/\/(?:example\.com|example\.net|example\.org)\/fixture-([a-z0-9][a-z0-9-]{0,39})$/u.exec(v);
  return m !== null && m[0] === v && fixtureTextValid('fixture: ' + m[1]);
}
export function referenceTagValid(v) {
  if (typeof v !== 'string') return false;
  const m = /^fixture-tag-([a-z0-9][a-z0-9-]{0,23})$/u.exec(v);
  return m !== null && m[0] === v && fixtureTextValid('fixture: ' + m[1]);
}

function validateValue(kind, v, provenance) {
  if (kind === 'memory') {
    exact(v, ['category', 'confidence', 'text']);
    requireThat(
      between(v.category, ['fact', 'preference']) &&
        between(v.confidence, ['self-reported', 'unverified', 'verified-fixture']) &&
        (v.confidence !== 'verified-fixture' || hash(provenance.evidenceSha256)) &&
        fixtureTextValid(v.text),
      'PASS_SYNTHETIC_ONLY'
    );
  } else if (kind === 'ledger') {
    exact(v, ['entryType', 'currency', 'amountMinor', 'period', 'occurredOn']);
    requireThat(
      between(v.entryType, ['income', 'expense', 'transfer', 'principal', 'interest']) &&
        currency(v.currency) &&
        amount(v.amountMinor) &&
        month(v.period) &&
        date(v.occurredOn) &&
        v.occurredOn.slice(0, 7) === v.period &&
        v.occurredOn <= provenance.asOf
    );
  } else if (kind === 'policy') {
    exact(v, [
      'policyType',
      'currency',
      'coverageMinor',
      'premiumMinor',
      'frequency',
      'coverageFrom',
      'coverageThrough',
      'renewalOn',
      'documentSha256'
    ]);
    requireThat(
      between(v.policyType, [
        'medical',
        'critical-illness',
        'accident',
        'life',
        'annuity',
        'other'
      ]) &&
        currency(v.currency) &&
        amount(v.coverageMinor) &&
        amount(v.premiumMinor, true) &&
        between(v.frequency, ['monthly', 'quarterly', 'annual', 'once']) &&
        date(v.coverageFrom) &&
        (v.coverageThrough === null ||
          (date(v.coverageThrough) && v.coverageThrough >= v.coverageFrom)) &&
        (v.renewalOn === null || (date(v.renewalOn) && v.renewalOn >= v.coverageFrom)) &&
        (v.documentSha256 === null || hash(v.documentSha256))
    );
  } else if (kind === 'reference') {
    exact(v, ['title', 'url', 'note', 'tags']);
    requireThat(
      fixtureTextValid(v.title) &&
        referenceUrlValid(v.url) &&
        (v.note === null || fixtureTextValid(v.note)) &&
        Array.isArray(v.tags) &&
        v.tags.length <= 8 &&
        Object.keys(v.tags).length === v.tags.length &&
        [...v.tags].every(referenceTagValid) &&
        new Set(v.tags).size === v.tags.length,
      'PASS_SYNTHETIC_ONLY'
    );
  } else requireThat(false, 'PASS_UNSUPPORTED_RECORD_KIND');
}

export function validateInput(input, members) {
  exact(input, ['kind', 'memberId', 'provenance', 'value']);
  requireThat(kinds.includes(input.kind), 'PASS_UNSUPPORTED_RECORD_KIND');
  requireThat(
    memberIdValid(input.memberId) && members.includes(input.memberId),
    'PASS_SCOPE_DENIED'
  );
  provenanceValid(input.provenance);
  validateValue(input.kind, input.value, input.provenance);
  return input;
}
const bodyFields = [
  'schemaVersion',
  'mode',
  'ownerId',
  'memberId',
  'recordId',
  'revision',
  'previousSha256',
  'kind',
  'status',
  'provenance',
  'value'
];

export function validateRecord(record, ownerId, members) {
  exact(record, [...bodyFields, 'sha256']);
  requireThat(
    record.schemaVersion === RECORD_SCHEMA && record.mode === MODE,
    'PASS_SYNTHETIC_ONLY'
  );
  requireThat(
    ownerIdValid(record.ownerId) &&
      record.ownerId === ownerId &&
      memberIdValid(record.memberId) &&
      members.includes(record.memberId),
    'PASS_SCOPE_DENIED'
  );
  requireThat(kinds.includes(record.kind), 'PASS_UNSUPPORTED_RECORD_KIND');
  requireThat(
    recordIdValid(record.recordId) &&
      integer(record.revision, 1, MAX_VERSIONS) &&
      (record.revision === 1 ? record.previousSha256 === null : hash(record.previousSha256)) &&
      between(record.status, ['active', 'deleted']) &&
      hash(record.sha256)
  );
  provenanceValid(record.provenance);
  if (record.status === 'deleted') {
    requireThat(record.revision > 1 && record.value === null);
  } else validateValue(record.kind, record.value, record.provenance);
  const { sha256, ...body } = record;
  requireThat(digest(body) === sha256, 'PASS_RECORD_INTEGRITY');
  return record;
}

export function makeVersion({ ownerId, input, recordId, prior = null, deleting = false }) {
  const body = {
    schemaVersion: RECORD_SCHEMA,
    mode: MODE,
    ownerId,
    memberId: input.memberId,
    recordId,
    revision: prior === null ? 1 : prior.revision + 1,
    previousSha256: prior?.sha256 ?? null,
    kind: input.kind,
    status: deleting ? 'deleted' : 'active',
    provenance: input.provenance,
    value: deleting ? null : input.value
  };
  return { ...body, sha256: digest(body) };
}
export const ordered = (records) =>
  [...records].sort((a, b) =>
    a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : a.revision - b.revision
  );

export function validateHistory(records, ownerId, members) {
  requireThat(Array.isArray(records) && records.length <= MAX_VERSIONS, 'PASS_LIMIT');
  const previous = new Map();
  for (const r of records) {
    validateRecord(r, ownerId, members);
    const p = previous.get(r.recordId);
    requireThat(
      p
        ? r.revision === p.revision + 1 &&
            r.previousSha256 === p.sha256 &&
            r.memberId === p.memberId &&
            r.kind === p.kind &&
            p.status !== 'deleted'
        : r.revision === 1 && r.previousSha256 === null && r.status === 'active',
      'PASS_HISTORY_CONFLICT'
    );
    previous.set(r.recordId, r);
  }
  requireThat(same(ordered(records), records), 'PASS_HISTORY_ORDER');
  return previous;
}
