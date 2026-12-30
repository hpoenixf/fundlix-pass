# Synthetic financial-document review

This SDK adapter is a first, deliberately small slice of [#4](https://github.com/hpoenixf/fundlix-pass/issues/4). It accepts invented page transcripts and a separately supplied extraction candidate, then prepares **one** ordinary ledger or policy record for explicit review. It does not upload, open, OCR, store or authenticate any real PDF. It does not infer investment performance, recommend products, expose raw documents to an Agent, or change key management. Real PDF storage and additional financial record types remain unimplemented; an explicit local fixture-transcript archive is available below. Never use real statements or policies.

## Source and candidate

An object with exact schema `fundlix-pass-fixture-document@1` contains `mode:"synthetic"`, the selected fixture `ownerId`, `sourceType` (`investment-statement` or `insurance-policy`), `asOf` (calendar date), `pages` and `contentSha256`. Pages have contiguous 1-based `page` values and nonempty lines of existing valid fixture text; eight pages, 32 lines per page at most. The digest is the existing canonical JSON digest of the pages, **not a raw PDF hash or authentication of the issuer**. The source transcript is supplied locally by the caller. Preview and ordinary record commit do not automatically archive it; explicit synthetic transcript storage is described below.

The separate `fundlix-pass-financial-extraction@1` object contains the matching `contentSha256` and at most 32 rows, each exactly `{candidateId, memberId, type, page, line, certainty, value}`. Candidate IDs are fixture-only. `page` and `line` select a real supplied line and cannot repeat. The supplied extraction is untrusted even when `certainty:"stated"`.

- `contribution`, `interest`, `fee`: explicitly extracted `{currency,amountMinor,occurredOn}`. The adapter maps these to the existing ledger's principal, interest and expense entries, deriving period from the given date. Units are canonical minor-unit strings; no implicit float, currency conversion or return computation.
- `policy`: explicit `{policyType,currency,coverageMinor,premiumMinor,frequency,coverageFrom,coverageThrough,renewalOn}`. The existing validator rejects incompatible dates and amounts. The adapter binds the policy's `documentSha256` to the verified **fixture page** digest. Nullable coverage/renewal dates remain null, not fabricated terms.
- `holding-snapshot`, `transaction`, `valuation`, `withdrawal`: unsupported in this narrow adapter, with null value and a visible unsupported status. They are not relabelled as cashflows or guessed to be holdings/returns. `certainty:"uncertain"` or `"missing"` also requires null value: obtain clearer source evidence instead of filling an amount with zero.

## Review, one record at a time

Use the same selected synthetic owner/member scope for the original Pass service and the adapter. The SDK subpath is available in the experimental synthetic-only npm candidate; from a source checkout the same module is `src/import/financial-document.mjs`. No public npm publication is claimed.

```js
import {
  readFinancialDocumentState, previewFinancialDocument, prepareFinancialDocumentCreate
} from '@fundlix/pass/financial-document'

// pass is the existing openPass(options) SDK handle; scope is { mode, ownerId, members }.
const snapshot = readFinancialDocumentState(pass, scope)
const preview = previewFinancialDocument(scope, document, extraction, snapshot)
// Owner inspects the numbers and the supplied source at its original page and line.
// Only explicitly select a review-required candidate from that exact preview.
const prepared = prepareFinancialDocumentCreate(scope, document, extraction,
  readFinancialDocumentState(pass, scope),
  { previewSha256: preview.sha256, candidateId: 'fixture-candidate-contribution' })
const receipt = pass.create({ operationId: 'confirm-contribution', ...prepared })
```

The snapshot reads selected existing ledger/policy IDs and their complete original versions using the same SDK, including deleted records, and rejects an observed intervening generation. The preview's digest binds the generation, selected scope, verified page digest, candidate evidence and comparisons. If any generation or preview changes, review again; do not automatically retry an unknown commit.

A stable evidence digest binds the original page line to its document and fixture owner, not to the extracted amount or claimed member. It is stored in the existing provenance field. The existing record SHA separately binds the confirmed value. The preview includes the anchor and line digest but never the source line text. Exact matching current records are `already-current`; different interpretations of a known anchor are `source-conflict`; deleted sources are not resurrected. Known equal typed values on different source anchors or within the same extraction are `comparison-required`, because an overlapping statement and a separate identical transaction cannot be distinguished automatically. An unresolved case produces no create request; no override, update or batch write is introduced.

Confirmation recomputes the preview, accepts only one `review-required` candidate and returns the original create input and expected generation. It does not write itself or grant authorization. The existing Pass service retains the actual generation-CAS and operation receipt, including exact request replay and read-only receipt recovery. An ordinary explicit selected JSON export of the resulting records preserves the source digest, values and revision chain; raw pages, key material and unselected records are absent. Such exports are synthetic owner-selected data, not automatically safe to share.

The [financial document tests](../test/financial-document.test.mjs) exercise a fully invented statement and policy, repeat and changed extractions, edits/tombstones, wrong owner/member, source and unit refusals, stale-confirmation rejection, durable readback and separate-vault round trip. No OCR provider, network, server, model or real financial record is used.

### Review an invented document from the local CLI

For an unpublished synthetic source/package candidate, use the same local synthetic vault binding
as the ordinary CLI. The `preview-financial-document` command accepts JSON
`{members,document,extraction}` on stdin and returns the existing SDK review projection.
The `prepare-financial-create` command takes the same envelope plus
`approval:{previewSha256,candidateId}`, based on the explicit review. Both commands are read-only.
They work only on the existing invented page/extraction format and do not return original line text,
read a real PDF, perform OCR or import anything automatically.

The prepared request contains the expected current generation and validated ordinary input, not a
write receipt or an operation ID. Only a separate explicit ordinary `create` with a caller-chosen
operation ID, the reviewed preparation and generation check can write. If the vault changed,
preview and review again; never blindly retry an unknown write. The published alpha.1 package
is unchanged by this source candidate.

### Share one field without exporting a record

Use `selectFinancialSummary(pass, scope, {recordId, memberId, expectedSha256, fields})`
from the financial-document SDK after the owner chooses a current financial record
and its fields. With `fields: ['renewalOn']`, the only payload is the renewal
date (or `null`), labeled as a synthetic policy. No identifier, document hash,
raw text, other policy, or prior revision is returned. This produces local
plain data; it neither grants access nor sends anything. If the record was
edited or removed, show the current state and ask the owner to select again.

Ledger selections: `entryType`, `amount`, `occurredOn`. Policy selections:
`policyType`, `coverage`, `premium`, `coveragePeriod`, `renewalOn`.
Money always includes currency and the exact minor-unit string, and premiums
include billing frequency. There is no default selection. Use ordinary
selected-record export only when full-fidelity transfer is actually intended.


The same read-only projection is available as the local command
`fundlix-pass --synthetic --vault DIR --owner fixture-owner-ID financial-summary`.
Supply a single JSON object on stdin with `members`, `recordId`, `memberId`,
`expectedSha256`, and `fields`. The ID and digest come from an owner-reviewed
current `read` result; fields are chosen explicitly. Output is only the
selected JSON summary, never a write receipt or a transport. The command
uses the same SDK validation and synthetic demonstration key as the other
local commands.

### Scope of duplicate checks and source retention

A review only compares records and revisions inside the explicitly selected member
scope. In a household with multiple members, reviewing the same source line under
two disjoint member selections can create two ordinary records. Use one complete,
explicit owner-authorized financial review scope for a document shared across
members; do not treat a narrow preview as an owner-wide duplicate guarantee.
Do not broaden a member selection automatically.

Ordinary preview and record commit also do not archive the original bytes. The
explicit fixture-transcript archive below can retain those canonical transcript
bytes, but not the original PDF. The anchor digest identifies a supplied fixture
page and line; it cannot on its own recover the transcript, the document itself,
or a page location without the original supplied context. The existing
record export and selected summary do not substitute for an original-document
archive. A future archive and owner-wide source identity check must preserve
member isolation and bind confirmation to the existing write/receipt transaction.

### Optional local fixture-transcript archive

The synthetic SDK can now keep one **canonical invented page transcript**, format
`canonical-financial-transcript-json@1`, in an explicitly selected independent
archive directory. This is **not** PDF ingestion or PDF storage. The original
fixture transcript bytes are `Buffer.from(canonical(document), 'utf8')`, using
the existing restricted canonical JSON codec (no trailing newline). Maximum
input 256 KiB, existing page/line bounds still apply. Opaque bytes, real-mode
documents, noncanonical JSON and invalid page digests are all refused before
a new directory is initialized.

```js
import {
  archiveFinancialFixture, recoverFinancialFixtureReceipt, readArchivedFinancialFixture
} from '@fundlix/pass/financial-document'

// archiveOptions: explicitly chosen private local archive directory, synthetic owner
// and the existing in-memory key provider binding. Never reuse the ordinary vault path.
const receipt = archiveFinancialFixture(archiveOptions, originalFixtureBytes)
const selectedArchive = {
  documentSha256: receipt.documentSha256,
  originalSha256: receipt.originalSha256
}
// Recovery returns metadata only; exactly selecting both hashes in the explicit
// owner-bound archive allows the original synthetic transcript to be retrieved.
recoverFinancialFixtureReceipt(archiveOptions, selectedArchive)
const transcript = JSON.parse(readArchivedFinancialFixture(archiveOptions, selectedArchive))
// Use the ordinary preview / explicit selection / create receipt workflow above.
```

The original-byte digest hashes the entire canonical transcript. The page digest
still identifies the supplied pages, and the existing financial record's evidence
anchor binds page/line. No inferred issuer identity, PDF hash, archive path, raw
text, or credentials are added to ordinary records or the selected summary. No
catalog or automatic lookup is provided; retain the local explicit receipt
selection and archive location. Do not infer a source location from the digest.
The same exact original in the same selected archive directory is idempotent and
returns the same metadata receipt; different originals never overwrite it.
An incomplete or unknown publication must be reconciled with that exact location
and both hashes, not replayed into a new directory. Separate directories are
independent: this does not guarantee global deduplication.

The archive reuses the original private directory and authenticated generation-zero
storage with durable readback. It introduces no parallel encryption, background
uploads, document parsing/extraction, MCP or CLI exposure, or real member/client
authorization. Keep [the synthetic safety boundary](security.md). A separate
storage-primitive test roundtrips a tiny invented PDF binary via bounded
canonical base64 and SHA-256. This demonstrates reversible encrypted binary
storage mechanics, **not** a public PDF ingress or real-document security
qualification. Actual owner-selected source PDF storage, secure keys, retention,
member permissions and the owner-wide typed source identity from #4 remain
separate unfinished acceptance work.
