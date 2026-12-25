# Fundlix Pass

**你的数据护照 · Your Personal Data Passport**

Fundlix Pass is an independent, local-first data foundation for the AI era. Your memories, personal bills, household financial records, insurance policies, passwords and credentials belong to you, not a particular model or Agent. Privileged secrets are a separate security domain.

## Design principles

- **Independent:** usable without Fundlix Agent, OpenBao, model APIs or a cloud account.
- **Zero third-party runtime dependencies:** use the standard library for the core.
- **Portable:** documented, versioned records; verified import/export and synchronization.
- **Owner-controlled:** explicit scoped access, provenance, revision history, conflict handling, and recoverable writes.
- **AI-ready:** typed interfaces for Agents; durable writes and receipts, not unverified claims from a chat model.

## Architecture

1. Security and storage: encryption, key-provider interfaces, scoped access, auditing, backup and recovery.
2. Domain records: memory, bills/ledger, insurance policies; separately privileged passwords and credentials.
3. Data service: validated operations, portable import/export, versioning, synchronization and conflict review.
4. Adapters: SDK, CLI, MCP and owner-approved text/JSON exports; optional GUI. All share the same core.

Initial milestone: independent ordinary records and secure storage. Privileged secrets are a separate milestone; they must never be exposed by ordinary search, text export, logs or model context. OpenBao may be an optional server key provider, not a requirement. No claim of replacing it before the relevant security contracts are met.

## Status

Design phase. No released package, supported sync backend, or production feature yet. See [P0 design and acceptance](https://github.com/hpoenixf/fundlix-pass/issues/1).

Never commit actual personal records, credentials or raw financial documents. Tests use synthetic data only.
