# Independent selected conversation retention (source-only)

**Synthetic fixtures only.** This experiment remains outside the frozen
initial npm package, SDK exports, CLI, MCP and any deployed service. Do not
use real conversations, personal information, credentials, private model
exports, attachments or authentic platform archives. It is not a vendor
export connector, general conversation parser, privacy classifier or real
authorization layer.

Issue #2 separates a retained conversation archive from derived candidate
memories. Normalization, selected extraction and review previously accepted
the caller-supplied archive but did not retain it. Re-entering that archive
after restarting a host is inconvenient, and storing a filtered subset
under the *original full archive's* digest would break the existing evidence
contract.

This experiment uses the existing bounded normalized synthetic archive schema,
its original canonical digest, protected fixture key provider and immutable
generation storage. The trusted host explicitly supplies an independent
directory, exact owner/member scope, archive SHA-256, and all message IDs it
chooses to retain. The adapter rejects a partial selection of the supplied
archive rather than silently retaining unselected messages or claiming a
partial copy has the full archive digest. A host can first create a distinct
smaller normalized archive that contains only messages selected for retention,
then independently select and verify its own digest. This stores normalized
JSON semantics, not byte-for-byte source vendor files.

One archive is written into one independent encrypted generation. Repeating
the exact archive and scope returns its original metadata receipt, not a
duplicate generation. A different archive/owner/member binding, wrong key,
corrupt or missing generation, or wrong selector fails closed; no automatic
overwrite or replacement. If committed publication cannot be read back, use
the original exact archive digest to recover its receipt, not another archive.
A receipt contains metadata, not conversation text or the storage path.

Explicit extraction selection from the retained archive invokes the existing
`prepareConversationExtraction` with the selected message IDs. It returns
the existing versioned packet with original source metadata, message order,
roles, exact lexical timestamps and evidence digest. No unselected text is
included. A separate `read-full` selection must explicitly name **all**
retained messages; this is only for a host deliberately recovering the original
normalized archive for existing preview and confirmation. It is not a default
export, permission grant, or instruction to send full conversations to an
agent. All roles and text remain untrusted transcript data. Ordinary memory
listing, export and startup briefing never invoke this adapter. The existing
review and unverified-memory rules are unchanged.

Tests exercise a genuine independent cold process using copied encrypted
conversation/key-file stores and only the original invented unlock material.
The selected extraction packet matches the original contract, the existing
memory confirmation retains the same evidence digest, and an explicitly
reviewed startup memory brief still does not disclose transcript text.
Wrong selection/scope/key, different archive, corrupt and absent history
deny reads/writes as appropriate while preserving the original archive.

This is local synthetic qualification only, inheriting the protected fixture
key and Linux same-process/filesystem limitations. No archive catalog,
automatic sync, real consent/authorization, vendor export coverage, raw
attachment retention, retention/deletion policy, cross-device grant, model
call, OCR, multi-archive atomic transaction or real-data security claim is
added. For recovery, the host must deliberately retain the original selected
digest and encrypted archive and key artifact independently of its unlock
material.
