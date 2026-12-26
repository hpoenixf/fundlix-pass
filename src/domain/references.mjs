import { digest, exact, requireThat, same } from '../core/codec.mjs';
import {
  MODE, membersValid, fixtureTextValid, referenceTagValid, validateInput, validateRecord
} from './records.mjs';

// Only the original selected records are read. No URL is visited or resolved.
// The before/after generation makes the advisory duplicate preview usable
// with the existing create/update compare-and-swap, never a second writer.
function snapshot(pass, members) {
  requireThat(membersValid(members), 'PASS_SCOPE_DENIED');
  const before = pass.verify();
  requireThat(before.mode === MODE, 'PASS_SYNTHETIC_ONLY');
  const records = pass.list({ members, kind: 'reference', includeDeleted: false });
  const after = pass.verify();
  requireThat(after.mode === before.mode && after.ownerId === before.ownerId &&
    after.generation === before.generation, 'PASS_GENERATION_CONFLICT');
  for (const record of records) {
    validateRecord(record, before.ownerId, members);
    requireThat(record.kind === 'reference' && record.status === 'active', 'PASS_SCOPE_DENIED');
  }
  return { ownerId: before.ownerId, generation: before.generation, records };
}

export function previewReference(pass, input) {
  exact(input, ['kind', 'memberId', 'provenance', 'value']);
  requireThat(input.kind === 'reference', 'PASS_UNSUPPORTED_RECORD_KIND');
  validateInput(input, [input.memberId]);
  const { ownerId, generation, records } = snapshot(pass, [input.memberId]);
  const matches = records.filter((record) => record.value.url === input.value.url).map((record) => ({
    recordId: record.recordId,
    revision: record.revision,
    sha256: record.sha256,
    state: same(record.value, input.value) ? 'same-value' : 'different-value',
    value: record.value,
    provenance: record.provenance
  }));
  return structuredClone({
    mode: MODE, ownerId, memberId: input.memberId, expectedGeneration: generation,
    candidateSha256: digest(input), status: matches.length ? 'duplicate-url' : 'new', matches
  });
}

export function searchReferences(pass, selection) {
  exact(selection, ['members', 'titleContains', 'tag'], 'PASS_SELECTION_REQUIRED');
  const { members, titleContains, tag } = selection;
  requireThat((titleContains === null || (typeof titleContains === 'string' &&
    titleContains.length <= 80 && fixtureTextValid('fixture: ' + titleContains))) &&
    (tag === null || referenceTagValid(tag)) &&
    (titleContains !== null || tag !== null), 'PASS_SELECTION_REQUIRED');
  const { records } = snapshot(pass, members);
  return structuredClone(records.filter((record) =>
    (titleContains === null || record.value.title.toLowerCase().includes(titleContains.toLowerCase())) &&
    (tag === null || record.value.tags.includes(tag))));
}
