# Changelog

## 1.2.2 · Faster private reads and crash recovery

- Check all five Apple Silicon read descriptors in one Python process. Keep the shared lock, signature verification and per-call ACL checks. The foreground agent also validates its own lock before opening the socket. Stop the old agent and run `setup` again after upgrading.
- Build Swift with a disposable module cache. Make the lock and crash tests independent of the shell language and the macOS temporary-directory alias.
- Reclaim verified staging files after an interrupted write without loading the ciphertext. Linux uses a private staging directory so that backups made with legacy filenames remain untouched.
- Enable Node 26.11.1 and later 26.x for the private vault and plugin CLI alongside Node 24.24.0 and later 24.x. The preview SDK and the DSH host have separate runtime requirements.

## 1.2.1 · OpenCode 2.0.6

- Load the [OpenCode 2 directory](docs/private-hosts.md#opencode-206) with an interactive standalone server. OpenCode 1.19.6 keeps its file entry.
- After terminal approval, require the host's one-time question permission and the Pass confirmation form. Refuse missing events, persistent permission, cancelled forms, child sessions and forks.
- Both npm plugins use 1.2.1. DSH, Codex, the shared vault format and the separate preview SDK keep their existing behavior. Apple Silicon remains a source preview.

## 1.2.0 · Linux x64 and Apple Silicon source preview

- Both plugins use 1.2.0. The standalone SDK stays on its independent preview channel.
- Added an Apple Silicon source preview with APFS and ACL checks, a foreground Swift service, desktop lifecycle handling and per-host authorization. See [desktop qualification and remaining limits](docs/mac-desktop.md).
- Added interrupted-write, lock, terminal and installed-client checks. Linux upgrade coverage includes DSH 1.1.0 and reading an edited vault with the previous CLI.
- Run `setup` from either installed CLI to build and verify one local arm64 PassAgent. Use `serve` in the foreground and Ctrl+C to stop. No prebuilt binary, Developer ID distribution, Keychain persistence or automatic startup.
- Fixed terminal restoration on macOS PTYs and Codex activation via symbolic links. Check the 1500-byte context before approval and keep the final hook guard for older grants.
- Added localized OpenCode cancellation and expired-request cleanup, retry after unconfirmed revocation and Linux cleanup of matching receipts and legacy session grants.
- Physical lock, sleep across expiry, independent accounts and system restart remain open in [#93](https://github.com/hpoenixf/fundlix-pass/issues/93).
