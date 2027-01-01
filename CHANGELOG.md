# Changelog

## 1.2.0 · Unreleased

- Both plugin packages target 1.2.0. The standalone SDK stays on its independent preview channel.
- Added an Apple Silicon source preview with APFS and ACL checks, a foreground Swift service, desktop lifecycle handling and per-host authorization. See [desktop qualification and remaining limits](docs/mac-desktop.md).
- Added interrupted-write, lock, terminal and installed-client checks. Linux upgrade coverage includes DSH 1.1.0 and reading an edited vault with the previous CLI.
- Prepared paired npm Trusted Publishing and public provenance checks. No stable macOS distribution has been issued.
