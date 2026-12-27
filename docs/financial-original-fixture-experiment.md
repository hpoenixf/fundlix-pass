# Preserve one invented financial original (source-only experiment)

**Synthetic fixture only. Do not upload any personal statement, policy, PDF,
password or credential.** This is a source-only experimental adapter, not in
the alpha package, SDK exports, CLI, MCP, site or service. The initial npm
artifact is unchanged. The fixture tests generate tiny original PDF bytes
locally, including binary marker and offsets. The adapter does not render,
parse, extract or authenticate PDF contents. Its small framing check is not a
PDF validator, malware scanner, data-loss-prevention mechanism or assurance
that arbitrary inputs are synthetic.

One host-selected private directory contains one immutable encrypted generation
of the raw bytes, using the unchanged storage engine and the independently
provided fixture key. A typed locator declares synthetic mode, owner, member,
statement/policy source type, PDF media type, exact SHA-256 of the original
bytes and byte length (at most 16 KiB). The scope and digest are checked again
after authenticated readback. An identical explicitly selected archive request
recovers the existing metadata receipt without another generation; a conflicting
original or member cannot overwrite that directory. There is no catalog or
global deduplication across independently chosen directories. A receipt has
only the locator and archive status, not the original bytes, path or key.
If publication could have succeeded without verified readback, recover the
receipt by the exact locator rather than create another archive.

The trusted host supplies the scope and an explicit purpose selection for
archive, receipt recovery, or original-byte read. A raw read returns bytes
only to this explicitly selected in-process caller. It is not user
authentication, a permission service, file download route, share grant or
cross-member/cross-process revocation. The caller must persist the encrypted
key artifact and archive separately, retain the original fixture unlock
material, and request a cold recovery explicitly. Lock, wrong key, wrong
scope, invalid selection, corrupt or missing generation fail closed. A missing
or incomplete directory does not cause read or retry to create a replacement.

The ordinary records vault and raw archive remain separate. Existing
financial transcript review, explicit validated fact creation, selected
financial summary, record listing/export and startup briefing work without
reading the original adapter. The test supplies a manually invented extraction
and confirms a ledger amount; this is **not OCR or verified extraction**. The
transcript hash and raw-original hash are different identities. The test
demonstrates they can coexist without disclosure of the raw original, not a
verified durable PDF-to-extraction lineage mapping or automatic document
retrieval. The host must preserve any cross-reference explicitly; designing
a durable linkage and authorized retrieval is a separate step. There is no
ordinary search index for original bytes and no archive registration in the
memory/record domain.

Tests preserve and recover byte-for-byte invented statement and policy inputs
and metadata receipts. A separate cold process restores a statement from its
private archive copy and protected fixture key artifact, with independently
supplied invented unlock material. Wrong scope, key, missing/corrupt archive and
operation mismatch deny access without new writes. No models, OCR, remote
storage, personal material, dependencies or actual credentials are used.

Temporary binary copies owned by the original adapter are overwritten on
validation failures and after archive or metadata verification. Explicit
original reads retain the returned bytes for the trusted caller; caller-owned
input is unchanged. This is best-effort Buffer cleanup, not erasure of
immutable base64 strings, the JavaScript heap, OS memory or copies made by
the trusted caller.

This experiment inherits the existing local Linux filesystem and same-process
key-provider limits. It does not solve hostile same-identity code, backup or
unlock recovery enrollment, key rotation, real member authentication or
authorization, consent/retention/secure deletion, atomic cross-store metadata
transactions, original-to-extraction provenance or real-data qualification.
Do not interpret successful fixture preservation as a production security
guarantee.
