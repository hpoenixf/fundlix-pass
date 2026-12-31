# macOS ARM64 local memory candidate (unreleased)

Scope: a trusted single-user Apple Silicon Mac; Node 24.24.x; local APFS; existing Apple `/usr/bin/python3` with `fcntl`, `getpass`, `termios`, `signal`, `warnings` and `ctypes`. This is the standalone `fundlix-dsh-memory` CLI only, for low-sensitivity text that can be recreated. The candidate is not an independent security audit or a claim that the already published 1.0.2 supports macOS.

The existing Linux implementation remains in use. The macOS candidate uses the OS advisory flock on an already-open, checked file descriptor via the system Python standard library; it fails closed if that prerequisite is absent. Python's TTY `getpass` rejects its non-terminal fallback. The candidate retains owner-only modes, refuses extended ACLs, symlinked vault paths and non-regular files. Native `fgetattrlist` and `acl_get_fd_np` verify the same opened descriptor as the POSIX owner/mode check, with strict length validation and fail-closed errors. HOME and backup parents must be canonical, owned by the current user, non-writable by group/others, and free of extended ACLs; read-only, non-local, non-APFS and removable-flagged volumes are rejected before creating storage. This does not qualify external-drive removal or every possible device. The existing encrypted format, atomic publication, independent backup and interruption handling are retained. No new service, package manager, Keychain access or persistent grant is installed; `/usr/bin/python3` may require Apple Command Line Tools on a different Mac. Do not weaken permissions to make a check pass.

Check the exact candidate in a new, explicitly selected isolated synthetic environment. Run `fundlix-dsh-memory doctor`, `init`, `add`, `list`, `backup FILE`, `verify-backup FILE`, then restore into an independent empty environment. Do not initialize over an existing library. The doctor checks tooling, not actual disk durability. Use only trusted, user-controlled ancestor directories for HOME and backup paths; never use a shared writable directory chain or a path that an untrusted account can replace. The checks bind file metadata to the opened descriptor but do not mechanically qualify every ancestor or guarantee race-free path-based operations against a hostile local account. No claim is made for Intel Macs, Windows, network/movable filesystems, hostile same-user processes, power-loss recovery, real confidential records, or a separate account's vault.

**DSH private session sharing remains Linux-only.** `share`, `revoke`, `lock` and private-session `/pass` commands are rejected on macOS; context stays empty. The older `@fundlix/pass` core SDK/MCP/fixture storage and `fundlix-dsh-demo` retain their separate Linux-only platform gate, and are not qualified by this work. Do not use macOS as proof of A/B session isolation.

## Maintainer verification

Use the exact official Node 24.24.0 runtime on a native Apple Silicon Mac with existing system Python3, a fresh test directory under a controlled workspace, and no real vault:

```sh
cd integrations/dsh
TMPDIR=/absolute/controlled/empty-test-dir node --test cli.test.mjs durability.test.mjs private.test.mjs
/usr/bin/python3 -B mac-storage.test.py /absolute/controlled/empty-test-dir
/usr/bin/python3 mac-local.test.py /absolute/path/to/node /absolute/controlled/empty-test-dir
```

The Python test uses a controlling PTY, fictional low-sensitivity text, intentionally fabricated test phrases, and independent new homes. It verifies cancellation, hidden input, read-back, an independently encrypted backup and actual recovery, and that macOS DSH sharing is rejected. The Node tests exercise separate process contention, SIGKILL recovery, tampering and no-overwrite, read-only metadata of devfs, synthetic ACL-bearing files and directories, and same-descriptor identity after a test pathname replacement. The native helper unit tests explicitly simulate malformed responses, non-local flags and ACL-query errors; they do not imply a mounted remote volume was tested. They do not prove power loss, multi-user/ACL adversarial isolation, a live model path or macOS DSH session sharing. Linux session-keyring tests are explicitly skipped on macOS and must still pass on Linux before release.
