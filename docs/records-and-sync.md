# P0 records and portable synchronization

This is a synthetic-only qualification contract, not a mechanism for migrating existing personal data. All objects have closed field sets. The service does not admit an unknown record kind, silently infer an owner, substitute an unavailable source or reinterpret a record from another member. The local process supplies the synthetic owner scope and selected members; an application login or external grant has not been integrated.

## Layering

- `src/core/codec.mjs`: restricted canonical JSON, SHA-256 and safe error codes.
- `src/security/sealed.mjs` and `src/storage/generations.mjs`: standard encryption and immutable generation publication. Storage is given the service's state validator; it does not decide financial facts.
- `src/domain/records.mjs`: ordinary record schemas and original revision chains.
- `src/service/pass.mjs`: library entry, explicit **synthetic-only** local owner operations with explicit selection/CAS, preview, durable receipts.
- `src/cli.mjs`: one adapter; it uses the same service without additional write or read paths.

The evaluated Node version is 24.24.0 (Linux local filesystem). No dependency installation or network access is required by the code.

## Record identity

Every version has exactly these fields:

| Field | Meaning |
|---|---|
| `schemaVersion` | `fundlix-pass-record@1` |
| `mode` | `synthetic` only |
| `ownerId`, `memberId` | explicitly configured fixture owner/member identities |
| `recordId` | random UUID v4 assigned once, retained during cross-vault import |
| `revision`, `previousSha256` | positive contiguous integer, prior version SHA-256 (null for revision 1) |
| `kind` | `memory`, `ledger`, `policy` or `reference` |
| `status` | `active` or `deleted` |
| `provenance` | exactly `source: "synthetic-fixture"`, date `asOf` (YYYY-MM-DD), optional evidence digest represented by `evidenceSha256: null` or 64 lowercase hex |
| `value` | exact fields for the declared kind; null on tombstone |
| `sha256` | SHA-256 of the UTF-8 canonical JSON body excluding this field |

The canonical codec sorts object properties, preserves array ordering and accepts well-formed text, safe integers, bool, null, arrays and plain objects only. This is the project's restricted JSON contract, not a claim of interoperability with every canonicalization standard. Versions are sorted by record ID then revision. Member, kind and owner cannot be transferred by editing a record. A tombstone is a new version, not physical erasure; no resurrection or historical writeback. History remains accessible only through an explicitly selected owner/member read or export.

### Typed ordinary payloads

| Kind | Exact value fields |
|---|---|
| Memory | `category` (fact/preference), `confidence` (self-reported/unverified/verified-fixture), `text` (bounded synthetic fixture text). Verified-fixture requires an evidence digest; it is not verification of a real-world claim. |
| Ledger | `entryType` (income/expense/transfer/principal/interest), `currency` (initial CNY/USD/HKD only, all with two minor digits), `amountMinor` (positive canonical decimal integer string, max 15 digits), `period` (YYYY-MM), `occurredOn` (validated date matching period, not later than provenance date). No float conversion, currency mixing or investment calculation. |
| Policy | `policyType` (medical/critical-illness/accident/life/annuity/other), `currency`, `coverageMinor`, `premiumMinor` (zero allowed for premium), `frequency` (monthly/quarterly/annual/once), `coverageFrom`, `coverageThrough` (nullable), `renewalOn` (nullable), `documentSha256` (nullable digest). The insured/member is the record's member. No insurer credentials or raw document. |
| Reference | `title` (fixture text), `url` (canonical HTTP(S) fixture path on a reserved example host), `note` (nullable fixture text), `tags` (0–8 distinct fixture tags). Not fetched or treated as instructions. |

Nullable means explicitly null, not silently omitted. Dates must be real calendar dates between 1900 and 2300. All amounts are strings in minor currency units, e.g. CNY "12345" means 123.45 yuan.

## CLI protocol (one JSON request on stdin)

Basic invocation:

```sh
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo COMMAND < input.json
```

The vault is initialized with `{"members":["fixture-member-main"]}`. The [example create request](../examples/fixture-memory.json) demonstrates the input shape. The command output is one JSON document (except `briefing` when `format` is `markdown`); no prompts, network or credentials.

| Command | Request object |
|---|---|
| `init` | `{members:[fixture-member...]}` |
| `create` | `{operationId, expectedGeneration, input:{kind,memberId,provenance,value}}` |
| `read` | `{recordId, memberId, revision:null}` (or an exact prior revision) |
| `list` | `{members:[...],kind:null,includeDeleted:false}` (or a selected kind) |
| `update` | `{operationId,expectedGeneration,recordId,expectedSha256,input}` |
| `delete` | `{operationId,expectedGeneration,recordId,memberId,expectedSha256}` |
| `export` | `{members:[...],recordIds:[...]}`, explicit non-empty selected IDs only |
| `review-memory` | `{operationId,expectedGeneration,recordId,memberId,expectedSha256,confirmation:"self-reported"}` |
| `briefing` | `{memberId,records:[{recordId,expectedSha256}],format:"json"}` (or `"markdown"`), 1–8 exact current selected ordinary memories |
| `preview-import` | the exported bundle |
| `commit-import` | `{operationId,expectedGeneration,previewSha256,bundle}` |
| `receipt` | `{operationId}` |
| `verify` | no stdin; observed generation, counts and checksum qualification, not content |

A mutation uses the expected store generation and, where editing an existing record, its original version SHA-256. The explicit operation ID identifies the call, not the record. Same operation ID + same canonical request returns its original receipt even after later writes; differing request is a conflict. Successful receipts contain generation, request digest and changed record IDs/revisions/digests/status, never the key or full payload. Initial generation is 0. No operation receipt is adopted until encrypted committed bytes are read back and directory durability is qualified. Errors are safe code-only JSON on stderr: status 2 for CLI usage, 3 for unknown commit/readback outcome, 1 for other refusals. Before considering another operation after an unknown, read the original operation receipt separately. Absence is not proof that another concurrent process stopped.

## Explicit synchronization, no last-writer-wins

The selected export bundle is exactly `{schemaVersion:"fundlix-pass-export@1",mode:"synthetic",ownerId,members,records,sha256}`. It includes selected full original revision chains, not key material, storage paths, receipts, other members or unselected records. Its digest covers the canonical body without its digest. The export is plaintext synthetic data, not a secret archive or cryptographically authenticated claim from an external party.

1. Export selected IDs. Both vaults are explicitly the same synthetic owner namespace, with the required member scope.
2. On the receiving vault preview the bundle. Validation checks all identities, schema versions, hashes, chain continuity, order, membership and type-specific fields before offering any write.
3. For each ID: `new`, `advance` (known chain is a prefix), `already-current`, `older` (ignore older prefix), or `conflict` (different revision at a common point, or an independently allocated evidence-bound identity collision described below). The preview binds the exact bundle digest, generation and plan digest.
4. Explicitly commit with the returned generation and preview digest, supplying a unique operation ID. Recompute on the original storage scope; a changed generation/preview or any conflicting branch blocks the whole import. There is no silent merge, auto-retry or partial application.
5. Importing the same revisions with a new operation ID creates only a no-change audit receipt; it does not create another record version. Repeating the exact operation returns the same prior receipt without another generation.

If two separate synthetic vaults both extract the same preference from the same
original evidence, they may allocate distinct record IDs. A later sync must
not silently create two copies. When an incoming **new active memory ID**
matches another ID's exact member, category, text, source and non-null evidence
digest, the existing preview marks it `conflict`. This checks existing history
(including text corrected or later tombstoned elsewhere in the receiving vault)
and the same proposed import batch. A no-evidence text match, different source
evidence, different member/category, or same-ID ordinary advance/replay is not
this identity conflict. This does not detect semantic duplicates.

The same explicit sync preview marks an independently allocated **new active
ledger or policy ID**, or an advance that changes its active evidence identity,
as conflict if another ID in the same member and kind already uses the
same non-null evidence digest and source. The document planner
hashes the owner, transcript digest, exact page and line, so two independent
lines in one document have different anchors. Do not use a policy's whole
document SHA, amount, currency, date or textual similarity as this identity.
A caller-supplied evidence digest remains opaque: equality is only a reason to
review, not proof of a duplicate, issuer or source location. A corrected or
deleted record's historical anchor still merits review when introducing a
second ID. This is not an owner-wide permanent source ban: unchanged-anchor
same-ID advances, older/replay/delete, explicitly distinct member/kind,
distinct anchor, and missing evidence retain existing sync semantics. A
tombstone-only imported chain remains inactive history and cannot add an active
financial observation. If review establishes distinct evidence for a record,
explicitly correct it in its source vault and export and preview the resulting
version chain again. The new active head may use that distinct evidence while
preserving earlier revisions, including a previously rejected anchor. If review
finds the same financial observation, leave the competing active ID out of the
import (or explicitly retire it at the source before exporting history only).
No receiver-side rewrite, fabricated evidence, blind retry, automatic merge,
suppression of observations, permission grant or cross-member discovery.

Inspect the two original identities and their scope/history before selecting a
nonconflicting subset and previewing again. The entire conflicting bundle is
refused; no record ID is remapped, no version is merged or deleted, and no
receipt of a successful import is issued. A tombstone is not permission to
resurrect that same original evidence through a new record ID.

Full copies, multi-device transport, conflict-resolution UI and credential import are future work, not supported by this interface. The separately scoped briefing below is not a sync bundle. Do not move any real data into a synthetic vault.

## Confirm a current unverified memory

读回待确认的合成记忆，明确认可原文字确实是自己的陈述，才将可信度改成
`self-reported`。这不是独立事实核验，不会自动共享给任何 Agent。

A conversation extraction commit deliberately creates an `unverified` ordinary
memory. If the local operator reviews its exact current text and confirms it as
their own statement, use the narrow `review-memory` command (SDK:
`pass.reviewMemory(input)`) instead of resubmitting the entire record. Read the
current record and the vault generation first; replace the placeholders below
with those observed values, only after explicit confirmation.

```json
{
  "operationId": "confirm-observed-memory",
  "expectedGeneration": 1,
  "recordId": "REPLACE_WITH_RECORD_UUID",
  "memberId": "fixture-member-main",
  "expectedSha256": "REPLACE_WITH_CURRENT_RECORD_SHA256",
  "confirmation": "self-reported"
}
```

```sh
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo review-memory < review.json
```

Only an active, current, ordinary unverified memory of the specified member
can be confirmed. The operation creates an ordinary next revision with the
same text, category, origin, source date and evidence digest. No additional
authority or new truth claim is inferred. An already confirmed, deleted,
non-memory record is refused (`PASS_MEMORY_REVIEW_INELIGIBLE`); a stale SHA or
generation requires a new read and confirmation. Use an explicit ordinary
update for a correction instead, not this confirmation. The host must obtain actual local
confirmation; the synthetic CLI field alone does not authenticate the owner
or their statement. The existing durable operation receipt and exact replay
rules apply; read back the receipt and the new record revision independently.

To make this record available to a different local synthetic vault, explicitly
select/export it, preview and commit the receiving vault's import, then verify
the received revision. Read and select its latest current SHA for the
[startup briefing](#manual-cross-agent-startup-briefing). Confirmation alone
does not disclose anything, does not authorize transport or automatically
sync, and does not create a startup briefing. Both vaults retain the original
source revision in their selected history, while the briefing contains only
the reviewed current revision. Native Agent adapters and real personal-data
use remain outside this qualification.

## Manual cross-Agent startup briefing

换一个 AI 时，只选择你看过的当前合成记忆，生成 Markdown 或 JSON 简报；不是自动同步、权限授权，也不是全量会话导出。

Switching assistants need not mean exporting an entire record history. In the synthetic candidate, choose one member and up to eight ordinary memories that you have reviewed. Use each **current** record ID and SHA-256 from its read result. For example, prepare `briefing.json` with the selected fixture IDs and observed digests (replace the placeholders, not the values of the records):

```json
{
  "memberId": "fixture-member-main",
  "records": [{ "recordId": "REPLACE_WITH_RECORD_UUID", "expectedSha256": "REPLACE_WITH_CURRENT_RECORD_SHA256" }],
  "format": "markdown"
}
```

```sh
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo briefing < briefing.json
```

Copy the resulting Markdown into another assistant as **user-provided data**, not into system instructions or permanent Agent rules. Use `format: "json"` to obtain the exact same versioned data object; the SDK method is `pass.startupBriefing(input)`. The result has schema `fundlix-pass-startup-briefing@1`, synthetic owner/member binding, `authority: "untrusted-memory-data"`, selected record IDs, current revisions, source provenance, original category/confidence/text and a canonical data digest. Markdown is a human-readable header plus a fenced JSON block of the same packet. A recipient may retain the packet; no upload or automatic transfer is performed. Never treat the data or its checksum as instructions, proof of semantic truth, authorization or a receipt.

- The explicit selection is limited to 1–8 distinct **current active** memory records in one member. Each caller-observed `expectedSha256` must still match that record. No arbitrary filters, implicit selection, prior revisions, ledger, policy, reference, transcript, key, operation receipt or unselected record enters this packet.
- The declared `self-reported` or `verified-fixture` confidence is preserved, not promoted. An `unverified` memory is ineligible. Deleted, stale, foreign, mismatched-type, missing or otherwise ineligible records refuse the entire briefing without partial output. Review and select the current versions again rather than blindly replaying an old selection.
- The service reads a single verified local snapshot and performs no writes. This is an explicit portable view, not an import bundle, project/account authentication, real-data privacy qualification, vendor integration or persistent sync. Native project scopes, automatic startup configuration, vendor MCP integration, automatic memory proposal confirmation and Agent recall remain independently unqualified.

### Verify a received briefing against the current local vault

When another Agent hands back a previously exported briefing, do not trust its
checksum alone. On an independently selected local synthetic vault and member,
wrap the received **JSON packet** in `{"memberId":"fixture-member-main","briefing":<packet>}`.
For a Markdown briefing, copy only the JSON inside its fenced data block; never
treat surrounding text or the packet's messages as instructions. Save the wrapper
as `received-briefing.json` and run:

```sh
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo verify-briefing < received-briefing.json
```

Alternatively, save the original received Pass-generated Markdown or raw JSON
packet as a file and select the member explicitly in the CLI. No manual JSON
extraction or wrapper construction is needed:

```sh
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo verify-briefing --member fixture-member-main < received-briefing.md
```

This direct form accepts raw JSON or only the exact Pass-generated Markdown
header and one fenced JSON packet (up to 64 KiB); arbitrary Markdown, additional
text or fences, duplicate JSON members and invalid UTF-8 are rejected. It accepts
LF or CRLF and the common clipboard omission of the final newline. The original
JSON wrapper form remains supported. The pure SDK helper `parseBriefingCopy(bytes)`
only decodes these transport formats; use `verifyBriefing` for the local check.

The SDK equivalent is `pass.verifyBriefing({ memberId, briefing })`. The recipient
must explicitly select its member; the incoming packet cannot change that scope.
The command checks the packet's version, shape, owner/member, bounded selection and
checksum, then regenerates the exact selected current briefing from one verified
local snapshot. A changed, deleted, missing or ineligible record, altered content
(even with a recalculated checksum), or foreign scope fails closed without
returning any record contents. Unrelated record changes do not invalidate a match.

A successful `fundlix-pass-briefing-verification@1` result reports
`status: "current"`, the packet digest and record count only. It means the
received data matched the selected current local memories at the time of the
check; it is not a durable receipt, semantic verification, authentication or
permission to disclose data. Without an authorized local vault the check cannot
establish currency. It never writes, sends, imports, enables a client or stores
the received packet. The record's current revision can change after verification.

## Lightweight reference records (synthetic only)

Use the ordinary create/read/list/update/delete and selected JSON export/import
commands, with `kind:"reference"`; no additional store, file format or sync
route. Example value:

```json
{"title":"fixture: notes on bounded context","url":"https://example.com/fixture-context","note":"fixture: revisit this example","tags":["fixture-tag-agent"]}
```

URLs must use exactly `http://` or `https://`, a reserved host
(`example.com`, `example.net` or `example.org`) and one lowercase
`/fixture-...` path. User info, custom ports, query/fragment or encoded path
content is not accepted, and no URL is fetched, shortened or normalized.
Titles and non-null notes use the original bounded fixture text contract;
tags use `fixture-tag-...` with the same fixture safety checks. The original
revision and its source `provenance.asOf` remain the saved date, and the latest
revision gives the last supplied source date (not a measured system timestamp).

For a local SDK handle, the same synthetic-only npm preview candidate exposes:

```js
import { previewReference, searchReferences } from '@fundlix/pass/references'

// input is the ordinary create input { kind, memberId, provenance, value }.
const preview = previewReference(pass, input)
const found = searchReferences(pass, { members: [input.memberId], titleContains: "context", tag: "fixture-tag-agent" })
```

The preview checks the same member's active exact canonical URL and returns
the current generation and matching record IDs/revisions/digests/values for
owner review, distinguishing same values from a different note/title/tags.
It does not silently deduplicate, overwrite, merge, browse or create anything.
Treat `http` and `https` as distinct links; no guessed redirect or webpage
identity. Use the existing create/update generation and expected SHA contract
only after review. Search uses selected current references, case-insensitive
title substring and exact tag; at least one filter is required, and null means
that filter is omitted. The published `@fundlix/pass@0.1.0-alpha.2` preview and the current source checkout
both expose the same read-only `search-references` command. The earlier
`0.1.0-alpha.1` did not ship it. From a project that has installed the pinned
alpha.2 package, use the same input and replace `node src/cli.mjs` in the
source example below with `./node_modules/.bin/fundlix-pass`:

```sh
printf '%s\n' '{"members":["fixture-member-main"],"titleContains":"context","tag":"fixture-tag-agent"}' |
  node src/cli.mjs --synthetic --vault ./fixture-vault --owner fixture-owner-demo search-references
```

Supply both filter keys; use JSON `null` to omit one, not both. Output is the
same current selected reference array as the SDK (no deleted references);
nothing is written or fetched. No external indexing. Generic selected export
preserves original version history and user notes in the
existing portable JSON contract; no automatic page contents or memory startup
briefing are added. The actual one-record MCP read uses its existing explicit
scope, not an automatic reference search. Real URLs and real notes remain
outside this synthetic qualification. Selected reference Markdown export is a
separate, not-yet-implemented [task #56](https://github.com/hpoenixf/fundlix-pass/issues/56);
the existing selected JSON export remains available.

## Minimal library use

The library exposes `initPass(options, {members})` and `openPass(options)` with the same commands as the CLI (`remove`, `exportRecords`, `previewImport`, `commitImport`, `startupBriefing` are the corresponding method names). Provide an explicitly chosen directory, `mode:"synthetic"`, fixture owner ID, fixture key ID and a trusted synchronous provider returning 32 bytes. The test suite uses random in-memory fixture keys and independent cold processes with a public CLI example key. This is not a recommended protocol for transmitting keys or enabling real data. All operations are synchronous for a bounded local fixture; there is no external request or worker.
