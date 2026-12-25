# Fundlix Pass

**你的数据护照 · Your Personal Data Passport**

Fundlix Pass is an independent, local-first data foundation for the AI era. Your memories, household financial records and insurance policies belong to you, not a particular model or Agent.

## Design principles

- **Independent:** usable without Fundlix Agent, OpenBao, model APIs or a cloud account.
- **Zero third-party runtime dependencies:** use the standard library for the core.
- **Portable:** documented, versioned records; verified import/export and synchronization.
- **Owner-controlled:** explicit scoped access, provenance, revision history, conflict handling, and recoverable writes.
- **AI-ready:** typed interfaces for Agents; durable writes and receipts, not unverified claims from a chat model.

Initial scope: memory, household ledger and insurance policy records. Other data types can follow once the core contract is stable. OpenBao may be an optional server key provider, not a requirement; service credentials are a separate concern.

## Status

Design phase. No released package, supported sync backend, or production feature yet. See [P0 design and acceptance](https://github.com/hpoenixf/fundlix-pass/issues/1).

Never commit actual personal records, credentials or raw financial documents. Tests use synthetic data only.
