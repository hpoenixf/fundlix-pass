# P0 security boundary (synthetic only)

**Do not use this candidate for personal data, real passwords, credential material, authentic bills or policies.** It has not had independent cryptographic, key-management, operating-platform or security qualification for real records.

## What has been implemented

- Standard Node AES-256-GCM authenticated encryption of entire local state generations, new random 96-bit nonce per encryption and 128-bit tag. The AAD binds the envelope schema, synthetic mode, owner, key ID and nonce. Owner and key identifiers in the envelope header are visible metadata.
- An injected synchronous key provider returns a 32-byte in-memory key. The core never writes a key file, fetches a secret, requests a credential or logs key material. The CLI's intentionally public, deterministic **fixture** key demonstrates portability only; anyone can derive it. Independent tests use random in-memory synthetic keys; this does not prove protected key storage, secure unlock or key rotation. Local memory wiping is best-effort, not process-memory protection.
- Linux local filesystem only: verified directory owned by the operating user with mode 0700, committed files 0600, and checks against symlink traversal for the selected directory and committed generation reads. An open handle binds the selected directory's device/inode, checks that identity before and after reading and at the write/publish/durability boundaries, and refuses a changed path instead of silently selecting a different vault. This is a local, in-process stability check, not a persistent vault identity or an openat-style guarantee against a hostile process moving paths between individual filesystem operations. Operate under a stable, trusted local directory. No unqualified platform or network/filesystem support.
- Immutable encrypted generations contain revision history and operation receipts. Stage a fully written encrypted byte sequence in the same private directory, fsync it, then create the next generation name via an atomic hard link (cannot replace an existing name). Synchronize the directory entry. Two writers sharing a generation cannot both commit. A crash before publication leaves the previous generation. A crash after the link can leave an encrypted pending hard link, never a partly written committed file. A receipt/replay independently validates the committed generations and synchronizes the directory; a sync failure or observed path change after publication yields `PASS_OUTCOME_UNKNOWN` rather than a success receipt. An ordinary path change detected before publication is refused; pending encrypted files in a moved directory are not cleaned by guessing another path. No automatic replay with a new operation ID.
- Reopen reads and authenticates the bounded, contiguous generations, verifies their byte links, all original record chains, and receipt succession. A wrong/unavailable key, corrupt ciphertext, unexpected scope, missing intermediate generation or an unsafe selected directory or committed generation fails closed. Unreferenced pending generation names are not treated as committed records. Import validates the entire selected bundle and canonical digest before committing. Checksums are integrity evidence, not external identity or permission.
- CLI/MCP byte ingress and stored JSON parsing reject duplicate object member names, including equivalent escaped names, instead of silently accepting the last value. Normal JSON whitespace and escapes are supported. A direct SDK caller supplies already-decoded data, so must prevent ambiguity in its own byte parser before calling Pass.
- The ordinary schema only accepts four types with explicit synthetic owner/member/source markers. The reference type is limited to canonical HTTP(S) fixture paths on reserved example domains, with no credentials, query strings or fragments; its title, note and tags remain restricted fixture fields. References are inert selected record data: no URL is visited, content is fetched or copied, or permission is granted. It rejects unknown fields, unsupported credential/password types, real-data mode, and commonly unsafe text in the deliberately limited fixture memory field. It does **not** have a reliable personal-data or secret classifier. Never disguise real data as synthetic. The service does not contain a privileged store, raw credential export, OCR, Agent context router or model API.

## Limits that must stay visible

The P0 fixture targets one local operating account and one selected synthetic owner. A different owner or undeclared member is not accepted, but a local user/process that can access the directory and derive the public example key has complete fixture access. This is not real multi-user authentication or grant revocation. Do not run network services around it. The synthetic stdio adapter requires explicit launch-time selection of one active record; it is not a real account/client authorization or device isolation mechanism. See [the MCP boundary](mcp-stdio.md).

The state stores at most 128 recorded operations and 256 record versions, with a 512 KiB bound on each plaintext generation. Full snapshots intentionally simplify process-crash recovery and are not a scalable permanent ledger yet. A tombstone hides a record from active listing but does not physically remove encrypted past versions. Pending encrypted fixtures left after a crash remain untouched; no automatic deletion or stale-lock takeover. A deliberate deletion of the latest complete generation by the operating user, an attacker with control of the filesystem/key or rollback of the whole backup may not be detectable without a separate trusted monotonic anchor. The tests exercise process interruption and sync failure, not power-loss behavior on arbitrary hardware. Filesystem durability depends on actual local filesystem support and fsync.

### Checking a restored synthetic backup against an independently retained receipt

After a successful durable write, keep the **complete original operation receipt**
in a separately trusted location, along with the selected vault's context. On a
cold restore, open the vault with its original owner and key provider and run
`verify()`. Then read the original operation by `receipt({operationId})`
(CLI `receipt` with `{"operationId":"<original ID>"}` on stdin) and compare
the complete returned JSON
object, not just the operation ID, generation or presence of a receipt.
An intact copy preserves the whole receipt. A valid older snapshot can still
pass the ordinary integrity check while missing that receipt, and a diverged
snapshot can have the same generation and operation ID but a different receipt.
A missing or different receipt must stop acceptance of the restore as the
expected snapshot; do not replay the operation automatically to make it match.
Keep both copies available for independent review.

This detects a discrepancy relative to an independently retained, trusted
receipt. It does not guarantee latest-state recovery, detect all rollback or
forks after that receipt, create an access grant, revoke other copies, or
protect the receipt itself. Treat receipt metadata as scoped operational data,
not public telemetry.

Export is an explicit selection of ordinary records, including selected historical revisions; it is plaintext synthetic JSON for testing and should not be shared unintentionally. It contains no credential-domain fields, storage paths or encryption keys. Receipt hashes/identifiers are scoped operational data, not safe anonymous telemetry.

## Required before supporting real data

1. Independently review the storage, serialization, AEAD envelope, limits, atomicity and error paths, test on supported operating systems/filesystems.
2. Define a real OS-backed key provider and owner authentication/unlock, key rotation and recovery/backup, consent and retention/erase design. No plaintext secret file or fallback to the public fixture key.
3. Real scoped authorization for owner/member and separate grants by purpose, field and operation, expiry and revocation, with real readback/deny and no cross-owner leakage.
4. A separate reviewed secret domain (passwords, tokens, service credentials). Never feed a raw key or privileged secret into ordinary text export, logs, prompt, OCR or model context. OpenBao or OS keychain may become optional providers only after proper security qualification.
5. Remote sync, MCP and document extraction must remain separate authorized adapters, with explicit transport protections, validated provenance and no hidden background dispatch.

The current code and tests deliberately support only invented fixture data.

### Externally controlled fixture key availability

The injected key provider is called for each encrypted read and seal; an
already-open SDK handle does not keep a permanent decrypted vault or a cached
key as authority. A host can withhold its externally controlled fixture key
(for example, have its provider return null while locked), and future read,
receipt, export, write and archive operations fail closed. Restoring the exact
original key to the provider re-enables these operations; a wrong key does
not. No new key file, implicit public-demo fallback, rotation or deletion is
performed. The caller remains responsible for authenticating and controlling
the key source. This is a provider-availability contract, not a Pass
authentication or operating-system keychain service.

Tests exercise an existing open handle and archive before and after provider
denial, verify no new generations or changed archive bytes, and independently
restore encrypted copies with the explicitly supplied original fixture key.
An append also rechecks the exact preceding sealed generation under the same
temporary key used to seal the next one. If the provider becomes unavailable or
accidentally returns another valid-length key under the same key ID, the
append fails before publication; it cannot leave the history unreadable under
the original key. This check does not implement key rotation. A provider
denial during independent readback after publication is still an unknown
outcome, recoverable with the original key and operation ID.

Local sealing's best-effort temporary plaintext wipe also executes if the key
provider denies access; a decrypt chunk allocated before GCM authentication
finishes is wiped if the tag is rejected. No unauthenticated content is returned. These checks do not erase copies previously read by a
caller, revoke a key held by another process, or make backed-up ciphertext
unreadable to somebody who still has that key. Real keys, OS-backed unlocking,
recovery and grant revocation remain separate security qualification work.
