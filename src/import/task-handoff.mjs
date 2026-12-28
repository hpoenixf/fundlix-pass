// Source-only manual synthetic handoff. Not an execution engine, permission
// grant, vendor integration or published SDK endpoint.
import { canonical, exact, hash, parseJson, requireThat, sha256 } from '../core/codec.mjs';
import { fixtureTextValid, memberIdValid, ownerIdValid, validateInput } from '../domain/records.mjs';

const SCHEMA = 'fundlix-pass-task-handoff@1';
const VERIFIED = 'fundlix-pass-task-handoff-verification@1';
const AUTHORITY = 'untrusted-task-data';
const TASK_SOURCE = 'caller-reviewed-synthetic-task';
const INVALID = 'PASS_HANDOFF_INVALID';
// Experimental bounded fixture format; not a product/usage quota.
const MAX_LIST = 4;
const MAX_BYTES = 64 * 1024;

function instant(value) {
  requireThat(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(value) &&
    value.slice(0, 10) >= '1900-01-01' && value.slice(0, 10) <= '2300-12-31', INVALID);
  const millis = Date.parse(value);
  requireThat(Number.isFinite(millis) &&
    new Date(millis).toISOString() === value.slice(0, -1) + '.000Z', INVALID);
  return millis;
}

function boundedRows(rows) {
  return Array.isArray(rows) && rows.length <= MAX_LIST && Object.keys(rows).length === rows.length &&
    Array.from({ length: rows.length }, (_, index) => Object.hasOwn(rows, index)).every(Boolean);
}

function checkedTask(task, memberId) {
  exact(task, ['reviewedAt', 'validUntil', 'goal', 'artifacts', 'progress', 'blocker',
    'nextAction', 'evidenceLinks'], INVALID);
  requireThat(instant(task.reviewedAt) < instant(task.validUntil), INVALID);
  requireThat(fixtureTextValid(task.goal) && fixtureTextValid(task.progress) &&
    (task.blocker === null || fixtureTextValid(task.blocker)) &&
    (task.nextAction === null || fixtureTextValid(task.nextAction)), 'PASS_SYNTHETIC_ONLY');
  requireThat(boundedRows(task.artifacts) && boundedRows(task.evidenceLinks), INVALID);
  const artifacts = new Set(), links = new Set();
  for (const row of task.artifacts) {
    exact(row, ['name', 'revision'], INVALID);
    requireThat(fixtureTextValid(row.name) && typeof row.revision === 'string' &&
      /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(row.revision) && !artifacts.has(row.name), INVALID);
    artifacts.add(row.name);
  }
  for (const row of task.evidenceLinks) {
    exact(row, ['title', 'url'], INVALID);
    // Reuse the original reference validator: no real URLs, user info,
    // query/fragment, fetch, invented source or broader URL grammar.
    validateInput({ kind: 'reference', memberId,
      provenance: { source: 'synthetic-fixture', asOf: task.reviewedAt.slice(0, 10), evidenceSha256: null },
      value: { title: row.title, url: row.url, note: null, tags: [] } }, [memberId]);
    requireThat(!links.has(row.url), INVALID);
    links.add(row.url);
  }
}

export function prepareTaskHandoff(pass, input) {
  exact(input, ['memberId', 'records', 'task'], 'PASS_SELECTION_REQUIRED');
  requireThat(memberIdValid(input.memberId), 'PASS_SCOPE_DENIED');
  checkedTask(input.task, input.memberId);
  const task = structuredClone(input.task);
  const briefing = pass.startupBriefing({ memberId: input.memberId, records: input.records, format: 'json' });
  const body = { schemaVersion: SCHEMA, mode: 'synthetic', authority: AUTHORITY,
    ownerId: briefing.ownerId, memberId: briefing.memberId, taskSource: TASK_SOURCE,
    task, briefing };
  return structuredClone({ ...body, sha256: handoffDigest(body) });
}

function handoffDigest(body) {
  const serialized = canonical(body);
  requireThat(Buffer.byteLength(serialized) <= MAX_BYTES, INVALID);
  return sha256(serialized);
}

// A strict bounded JSON transport parser, not admission or verification.
export function parseTaskHandoffCopy(bytes) {
  return parseJson(bytes, MAX_BYTES, INVALID);
}

export function verifyTaskHandoff(pass, input) {
  exact(input, ['memberId', 'expectedSha256', 'asOf', 'handoff'], 'PASS_SELECTION_REQUIRED');
  const { memberId, expectedSha256, asOf, handoff } = input;
  exact(handoff, ['schemaVersion', 'mode', 'authority', 'ownerId', 'memberId', 'taskSource',
    'task', 'briefing', 'sha256'], INVALID);
  requireThat(handoff.schemaVersion === SCHEMA && handoff.mode === 'synthetic' &&
    handoff.authority === AUTHORITY && handoff.taskSource === TASK_SOURCE &&
    hash(handoff.sha256) && hash(expectedSha256), INVALID);
  requireThat(handoff.sha256 === expectedSha256, 'PASS_HANDOFF_INTEGRITY');
  requireThat(ownerIdValid(handoff.ownerId) && memberIdValid(memberId) &&
    handoff.memberId === memberId && handoff.briefing?.memberId === memberId &&
    handoff.briefing?.ownerId === handoff.ownerId, 'PASS_SCOPE_DENIED');
  checkedTask(handoff.task, memberId);
  const now = instant(asOf);
  // The host provides its independently observed review time; no guessed
  // timestamp or claim about a trusted wall clock or real access revocation.
  requireThat(now >= instant(handoff.task.reviewedAt) && now < instant(handoff.task.validUntil),
    'PASS_HANDOFF_EXPIRED');
  // External byte inputs use the strict size-limited parser above. Verify
  // the whole independently selected packet before invoking any vault read;
  // then reuse the original current-memory scope/revision/confidence checks.
  const { sha256: handoffSha256, ...body } = handoff;
  requireThat(handoffDigest(body) === handoffSha256, 'PASS_HANDOFF_INTEGRITY');
  const verified = pass.verifyBriefing({ memberId, briefing: handoff.briefing });
  return { schemaVersion: VERIFIED, mode: 'synthetic', authority: AUTHORITY,
    status: 'current', handoffSha256, memoryRecordCount: verified.recordCount };
}
