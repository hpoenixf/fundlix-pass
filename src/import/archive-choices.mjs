// Source-only synthetic archive chooser. No discovery, catalog, raw output,
// authority grant or published adapter. The trusted local host supplies its
// independently selected receipts and the matching local read options.
import { digest, exact, hash, integer, requireThat, same } from '../core/codec.mjs';
import { fixtureTextValid, memberIdValid, membersValid, ownerIdValid } from '../domain/records.mjs';
import { recoverOriginalFixtureReceipt } from './financial-original-fixture.mjs';
import { recoverOriginalFixtureReceiptV2 } from './financial-fixture-link.mjs';
import { recoverConversationFixtureReceipt } from './conversation-fixture-retention.mjs';

// Resource bound of this one synthetic experiment, not a product user or
// usage quota, or a proposed fixed future product setting.
const MAX_ENTRIES = 8;
const CHOICES = 'fundlix-pass-archive-choices@1';
const SELECTION = 'PASS_SELECTION_REQUIRED';
const DENIED = 'PASS_SCOPE_DENIED';
const CONFLICT = 'PASS_ARCHIVE_RECEIPT_CONFLICT';

function checkedScope(scope) {
  exact(scope, ['mode', 'ownerId', 'members'], DENIED);
  requireThat(scope.mode === 'synthetic' && ownerIdValid(scope.ownerId) && membersValid(scope.members), DENIED);
  return { mode: scope.mode, ownerId: scope.ownerId, members: [...scope.members] };
}

function prepared(scope, entry) {
  exact(entry, ['kind', 'options', 'receipt', 'label'], SELECTION);
  const { kind, options, receipt, label } = entry;
  requireThat(['original-v1', 'original-v2', 'conversation'].includes(kind) &&
    (label === null || (typeof label === 'string' && label.length <= 80 && fixtureTextValid(label))), SELECTION);
  const conversation = kind === 'conversation';
  exact(options, ['mode', 'ownerId', conversation ? 'members' : 'memberId',
    'directory', 'keyId', 'keyProvider'], DENIED);
  requireThat(options.mode === scope.mode && options.ownerId === scope.ownerId, DENIED);
  requireThat(typeof options.directory === 'string' && options.directory.length > 0 &&
    typeof options.keyProvider === 'function', SELECTION);
  if (conversation) {
    exact(receipt, ['schemaVersion', 'status', 'mode', 'ownerId', 'members',
      'archiveSha256', 'source', 'messageCount'], SELECTION);
    requireThat(membersValid(options.members) && membersValid(receipt.members) &&
      options.members.every(member => scope.members.includes(member)) &&
      receipt.ownerId === scope.ownerId && receipt.mode === scope.mode &&
      same([...options.members].sort(), receipt.members), DENIED);
    exact(receipt.source, ['format', 'sourceId', 'archiveId'], SELECTION);
    requireThat(receipt.schemaVersion === 'fundlix-pass-retained-conversation-fixture@1' &&
      receipt.status === 'archived' && hash(receipt.archiveSha256) &&
      integer(receipt.messageCount, 1, Number.MAX_SAFE_INTEGER) &&
      receipt.source.format === 'normalized-synthetic-export@1' &&
      ['sourceId', 'archiveId'].every(key =>
        typeof receipt.source[key] === 'string' && receipt.source[key].length <= 80), SELECTION);
  } else {
    exact(receipt, ['schemaVersion', 'status', 'locator'], SELECTION);
    const { locator } = receipt;
    exact(locator, ['schemaVersion', 'mode', 'ownerId', 'memberId',
      'sourceType', 'mediaType', 'contentSha256', 'byteLength'], SELECTION);
    requireThat(memberIdValid(options.memberId) && scope.members.includes(options.memberId) &&
      locator.ownerId === scope.ownerId && locator.memberId === options.memberId &&
      locator.mode === scope.mode, DENIED);
    requireThat(receipt.schemaVersion === 'fundlix-pass-original-fixture@1' &&
      receipt.status === 'archived' && locator.schemaVersion === 'fundlix-pass-original-fixture-locator@1' &&
      ['investment-statement', 'insurance-policy'].includes(locator.sourceType) &&
      locator.mediaType === 'application/pdf' && hash(locator.contentSha256) &&
      integer(locator.byteLength, 1, Number.MAX_SAFE_INTEGER), SELECTION);
  }
  // Read only these independently selected options. No path or provider is
  // ever accepted from archive content or returned in a choice. Snapshot the
  // caller's other metadata before calling any key provider.
  const chosenReceipt = structuredClone(receipt);
  return { kind, label, receipt: chosenReceipt, receiptSha256: digest(chosenReceipt),
    options: { ...options, ...(conversation ? { members: [...options.members] } : {}) } };
}

function verified(choice) {
  const { kind, options, receipt } = choice;
  let actual;
  if (kind === 'conversation') {
    actual = recoverConversationFixtureReceipt(options, {
      operation: 'recover-receipt', archiveSha256: receipt.archiveSha256 });
  } else if (kind === 'original-v1') {
    actual = recoverOriginalFixtureReceipt(options, { operation: 'recover-receipt', locator: receipt.locator });
  } else {
    actual = recoverOriginalFixtureReceiptV2(options, { operation: 'recover-receipt-v2', locator: receipt.locator });
  }
  // A correct locator alone is not proof of the exact retained receipt.
  requireThat(same(actual, receipt), CONFLICT);
  const common = { receiptSha256: choice.receiptSha256, label: choice.label };
  if (kind === 'conversation') return { ...common, type: 'conversation',
    digestSummary: actual.archiveSha256.slice(0, 12), messageCount: actual.messageCount };
  return { ...common, type: actual.locator.sourceType,
    digestSummary: actual.locator.contentSha256.slice(0, 12), byteLength: actual.locator.byteLength };
}

export function listVerifiedArchiveChoices(scope, entries) {
  const selectedScope = checkedScope(scope);
  requireThat(Array.isArray(entries) && entries.length >= 1 && entries.length <= MAX_ENTRIES &&
    Object.keys(entries).length === entries.length &&
    Array.from({ length: entries.length }, (_, index) => Object.hasOwn(entries, index)).every(Boolean), SELECTION);
  // Validate the whole declared selection and uniqueness before any read.
  const selected = entries.map(entry => prepared(selectedScope, entry));
  requireThat(new Set(selected.map(entry => entry.receiptSha256)).size === selected.length, SELECTION);
  return { schemaVersion: CHOICES, mode: 'synthetic', choices: selected.map(verified) };
}

// The host retains its exact entry and explicitly chooses one full receipt
// digest. Reauthenticate this receipt, not an arbitrary path chosen from text.
// Raw read/extraction remains the existing separate explicit operation.
export function verifySelectedArchiveChoice(scope, entry, selection) {
  exact(selection, ['receiptSha256'], SELECTION);
  const selected = prepared(checkedScope(scope), entry);
  requireThat(hash(selection.receiptSha256) && selection.receiptSha256 === selected.receiptSha256, SELECTION);
  return verified(selected);
}
