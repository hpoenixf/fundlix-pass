# Select an archive from verified metadata / 从已选档案回执中选择

**Source-only synthetic experiment (#53).** No actual personal documents,
credentials, conversations or data qualification. Not in published alpha,
CLI, MCP or ordinary record APIs.

A trusted host already has the explicitly selected, independently retained
archive receipts and their matching protected fixture options. It may request
a small metadata-only view rather than read every original or transcript.

```js
import { listVerifiedArchiveChoices, verifySelectedArchiveChoice } from './src/import/archive-choices.mjs'

// scope: {mode:"synthetic", ownerId, members} chosen independently by the host.
// entries: exact {kind, options, receipt, label} for already selected archives.
// kind: "original-v1", "original-v2" or "conversation"; never implicit fallback.
// options are the existing selected archive options (directory, fixture provider,
// and explicit owner/member binding). Set label to bounded fixture text or null.
const view = listVerifiedArchiveChoices(scope, entries)
// User explicitly selects one row; host keeps its original entry out of the view.
const chosen = verifySelectedArchiveChoice(scope, selectedEntry, {
  receiptSha256: selectedRow.receiptSha256
})
```

This experiment accepts between one and eight entries to bound fixture
resources in one call. It is not a user count, paid quota or proposed fixed
product setting. Every entry's declared scope and unique receipt digest are
validated before opening any archive. Originals require the selected member;
a conversation's full archived member set must be included in the independent
host selection. Each actual receipt is recovered using its existing,
explicit adapter and compared to the complete caller-retained receipt. The
v2 metadata recovery deliberately does not qualify the associated fact or
call the raw reader. One invalid, missing, mismatched or corrupt receipt
rejects the entire view; no archive or ordinary record is created or changed.

Each row returns only the archive type, optional explicitly supplied safe
fixture label, byte length or message count, abbreviated source digest and
a full receipt digest as an unambiguous selection identifier. No raw bytes,
transcript text, paths, provider, original full locator, source IDs or other
metadata. A receipt digest is neither authentication nor an access grant.
The output remains scoped, untrusted data; do not send it automatically.

After the distinct explicit selection, the helper reauthenticates that one
receipt. Use the selected host-held entry with the existing
`readOriginalFixture`, `readOriginalFixtureV2` or
`selectRetainedConversationFixture` operation and its exact explicit locator
or selected message IDs, as appropriate. These operations independently
verify their own selection; the chooser never automatically reads or returns
selected contents. If the separate host-held mapping is lost, reconstruction
or discovery from the digest is unavailable. No directory scan, background
sync, persistent catalog, source index or automatic loading is performed.

```sh
node --test test/archive-choices.test.mjs
```

The test creates two invented originals (including one with a real synthetic
v2 association), two retained invented conversations and ordinary facts. It
checks correct selected metadata and actual next reads, verifies that
unselected text and paths are absent, refuses out-of-scope input, duplicated
or changed receipts, missing mappings, corrupted archives and missing keys,
and rechecks exact unchanged generation bytes. It does not establish real
authorization, cross-device revocation, or production archive security.
