# Persist one protected fixture key envelope

**Source-only, invented fixture data only.** This adapter is outside the
initial alpha's package files, exports, CLI and MCP. It does not take human
passwords, real credentials, personal records, real documents or genuine
key material, and it is not an operating-system keychain. It does not change
the existing synthetic-only package or its first-release artifact.

The protected fixture provider previously returned encrypted envelope bytes;
the calling host had to persist them separately. A direct ordinary file
write can lose or partially replace the only wrapped data key. This
experiment supplies a narrow immutable local file boundary for one such
envelope, not a new vault or account.

- The host selects an **already existing**, stable Linux local directory it
  owns with mode 0700. The adapter uses a fixed filename. It rejects unsafe
  paths, symbolic links, nonregular or wrongly owned/mode files, oversized
  data, and a mismatched selection. It does not create a directory or
  discover existing credentials.
- The host explicitly supplies generated fixture unlock material and the
  selected envelope's exact byte SHA-256 and size. Authenticate the envelope
  using the unchanged protected fixture provider before allocating a pending
  file. Persist **only** the already-encrypted bytes, never the unlock material
  or unwrapped key. A wrong unlock or invalid proposed envelope writes nothing.
- Write a unique 0600 pending file, fsync it, then publish by an atomic hard
  link which cannot replace the fixed final name. Independently re-read and
  authenticate the selected bytes and fsync the bound directory before
  returning a metadata receipt. Exact repeated input recovers the same receipt;
  a different or corrupt existing file is never overwritten or silently
  regenerated. Two competing processes can either recover the same exact
  artifact or lose to a conflicting artifact.
- An interruption before publication may leave a pending encrypted file,
  not a successful receipt. The adapter never guesses which pending file
  to use or deletes another process's pending file. If publication may
  have succeeded without durable readback, including loss of the hard-link
  acknowledgement itself, return an unknown outcome.
  Recover only by explicit exact digest/size/authentication of the final
  file, not a new envelope or silently choosing another key. A missing
  envelope remains missing.
- Explicit readback returns the selected encrypted bytes to the calling
  host, not the decrypted key. The host must still open and unlock the
  existing provider with the same invented material, or no vault access
  is granted. The independent cold child test opens an existing vault and
  recovers the same fixture record, receipt and generation state.

Selection receipts contain hashes and sizes, not key material or paths.
The host must preserve the envelope, its selection and vault independently
of the original unlock material (for this experiment, only generated fixture
bytes). This does not implement enrollment, human-password security,
password reset, secure key backup transport, key rotation, anti-rollback,
cross-device grants, secure deletion, hostile same-process/same-UID
protection, or multi-user authorization. A lost or incorrect unlock
material cannot recover the existing vault. An independent backed-up
envelope and its original unlock material still work; lock is not global
revocation. The local directory identity checks mirror the existing
generation engine and do not guarantee hostile path race resistance or
power-loss behavior on arbitrary platforms/filesystems.

The tests exercise a genuine child process interruption before the hard
link, a lost acknowledgement after an actual hard link, deliberately injected
directory fsync failure after linking (unknown then explicit recovery), independent competing child processes, unsafe
files/directories, wrong unlock and corrupt/missing envelope. This is
evidence of the local fixture contract, not production security or operating
system qualification.
