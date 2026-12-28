# Verify a selected original-to-fact fixture link

**Source-only synthetic experiment.** Do not use actual bills, policies,
personal records, credentials or human passwords. Not exposed in npm, SDK
exports, CLI, MCP or a service. The initial alpha artifact remains unchanged.
The experiment does not perform OCR, extraction or validate financial truth.
This page describes the v1 caller-retained packet contract. The explicit
[source-only v2 association experiment](financial-link-v2-contract-draft.md)
qualifies a separate, selected metadata-only cold recovery path.

The original-byte SHA-256 and reviewed transcript SHA-256 identify different
objects. Neither asserts that a transcript came from a PDF, that a document
was issued by the claimed institution, or that a manually supplied extracted
value is correct. The experiment binds a trusted host's explicit selection,
not the physical truth of the source.

One possible workflow with the existing storage and record contracts:

1. Explicitly archive one invented original and recover its authenticated
   metadata receipt using its exact typed locator. This locator binds owner,
   member, source type, media type, byte length and raw SHA-256.
2. Supply an invented transcript and candidate rows separately. The existing
   financial review planner validates candidate, source, member, transcript
   line, generation and duplicate evidence. The selected proposal must be
   review-required. The experiment computes a compact review packet containing
   locator, transcript hash, candidate ID, selected evidence and preview digest,
   expected generation, exact proposed input and its digest. It omits raw bytes
   and transcript text. The operator can inspect the selected fact and explicitly
   confirm that exact review digest; a new preview or changed generation requires
   a new confirmation.
3. Prepare the normal core create request. Its existing 64-character operation
   ID is the full review digest. The existing candidate's line-anchor evidence
   hash is unchanged, preserving normal financial duplicate detection. The
   immutable core generation commits the exact create-request digest, operation
   ID and record revision together. The host explicitly retains the review
   packet and must use the same operation ID on unknown-outcome recovery. It
   must not retry a new operation ID merely because an acknowledgement failed.
4. Verify the retained packet on demand against the authenticated archive
   metadata and actual core receipt. Confirm the record's current revision,
   value, member, provenance and digest still agree. The verifier returns only
   metadata and the exact record revision reference, not PDF bytes or transcript
   text, and refuses a missing receipt, invalid digest, wrong scope, wrong
   candidate commitment, or stale/corrected record. Normal financial summaries,
   list/export or briefing do not invoke this experiment. Explicit original
   retrieval remains a separate operation. Archive authentication internally
   decrypts its one generation; no raw bytes are returned to the caller of the
   link verifier.

The existing generation makes the fact and its receipt atomic **within the
records store only**. It does not create a cross-store atomic transaction with
the independent original. If the original or retained review packet is lost,
the fact may still be committed but cannot be claimed to have a verified link.
A known or unknown mutation outcome does not grant access to the original.
There is no automatic rollback, catalog, durable intent store, packet storage
protocol, link discovery, retention/deletion or global deduplication. A
caller-retained packet is required even after cold recovery; its plaintext
test-file representation is only for invented data, not a recommendation to
store any actual user's metadata or private facts without protection. A later
revision needs its own policy for a new source link, not a silent reuse of the
old confirmation.

The trusted local host can call the original SDK directly, fabricate a packet
or choose an operation ID; the digest and receipt demonstrate exact
correspondence, not independently proven human consent, issuer identity,
authentic extraction or authorization. This is not a true multi-user ACL,
attestation, protection against the host, production key system or security
qualification. An actual product would need an authenticated review and
explicit protected packet retention, controlled cross-store failure recovery
and lifecycle policies before processing private information.

The tests use invented statement bytes and an intentionally supplied transcript
with independent text; they validate digest separation rather than claiming
that the original contains the extracted text. They inject a real core
post-publication readback failure, then independently recover its receipt and
verify the exact link, including cold process from both store copies, fixture
key envelope and retained metadata packet. Wrong hashes/scope/candidate,
missing receipt, wrong committed input under the same operation ID, absent
archive, and amended revision deny verified linkage without additional writes.
