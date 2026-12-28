# Local protected fixture key experiment

Source-only, **synthetic data only**. This experiment is not included in the
published alpha package, CLI, MCP, or SDK exports. It is not a real password
format, password manager, OS keychain, authentication service, or production
storage qualification. Never use actual passwords, credentials, records,
statements or policies. Do not republish the initial alpha artifact to include it.

The existing injectable key provider remains the interface to the storage core.
This experiment generates an independent random 32-byte fixture data key,
then wraps it with the existing sealed AES-256-GCM envelope using a key derived
from separate, caller-generated random 32-byte fixture unlock material. Only
the encrypted envelope and random salt need to be saved. The source-only
experimental format fixes its schema and bounded scrypt parameters; it rejects
unknown fields, oversized or noncanonical envelopes, scope mismatches and
invalid authentication. Those parameters demonstrate standard-library behavior
for randomly generated fixture material, not the security of a human-password
KDF configuration.

A local host supplies the encrypted bytes and explicitly calls unlock. The
returned session exposes its key-provider callback for the existing in-process
SDK. It starts locked; lock or a failed re-unlock clears the held temporary key
and denies subsequent storage operations. There is no public demo key fallback
or automatic file read/write, no password prompt or secret ingestion. The host
must independently persist the encrypted artifact with its fixture vault, keep
the original unlock material separately, and deliberately supply both during
cold recovery. Recreating an envelope generates a different data key and
cannot recover an existing vault.

Tests use an invented ledger fixture to verify the same record, commit receipt
and generation history after lock/unlock and independent cold process recovery.
Wrong unlock material, wrong owner/key ID, a changed salt, corrupt tag and
unsupported format deny access; failed operations do not modify the persisted
vault or encrypted artifact.

The unlocked provider is authority only within the trusted calling process.
The callback necessarily exposes key bytes to the storage core and other code
holding that callback. The process may retain other copies. JS buffers are
wiped only on a best-effort basis; immutable strings and runtime/internal
copies are not guaranteed wiped. This does not defend against hostile code in
the same process or same OS identity, or revoke an independent backup and its
unlock material. Lost unlock material has no recovery service. This experiment
does not implement durable key-file atomicity, recovery enrollment, secure
human-password acquisition, production KDF/format review, platform keychain
integration, key rotation, cross-device grants or erasure. All remain separate
qualification requirements before real records.


### Explicit rewrap of generated fixture unlock material

The source-only `rewrapProtectedFixtureEnvelope(options, encryptedFixtureBytes,
oldMaterial, newMaterial)` experiment accepts one selected encrypted envelope
and two independently generated, distinct, 32-byte fixture inputs. It
authenticates the original envelope under the same owner and key ID with the
old material, then wraps the **same data key** using a fresh salt, nonce and
wrapping key derived from the new material. The format is unchanged and the
only output is a new encrypted envelope. Wrong material, invalid or altered
envelopes, mismatched scope and identical old/new inputs are refused. It does
not alter caller-owned buffers; local wrapper and held data-key buffers are
cleared best-effort on exit.

There is no automatic file operation, activation or replacement. Save the new
encrypted artifact to a separately chosen private directory through the
existing [explicit key-file experiment](protected-fixture-key-file-experiment.md)
with its new exact hash/length selection. Verify cold unlock and the original
encrypted vault, records, receipts and selected raw fixture bytes against
independently retained evidence before trusting the new copy. If any result is
unknown, recover only the exact encrypted file/selection; don't make another
envelope or overwrite an existing one to guess an outcome. The old envelope
and the original vault/archive stay untouched.

The old material does not open the new envelope, nor vice versa. However, the
old encrypted envelope plus its old material still opens the same original
vault. This is **not data-key rotation, password replacement, global
revocation, erasure of other copies or authorization**. An already unlocked
session is unaffected. No human-password formats, real data, production grant
or new published SDK/CLI/MCP entry point is qualified by this experiment.
