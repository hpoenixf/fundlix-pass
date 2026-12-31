# Pass: capabilities and roadmap / 当前能力与路线图

[README (English)](../README.md) · [中文](README.zh-CN.md) ·
[Security limits](security.md) · [Contribution guide](../CONTRIBUTING.md)

## Published package versus current source / 已发布与源码

Pass is an independent, local-first Personal Data Passport. Its purpose is
to let owners carry select personal records between AI tools, without requiring
Fundlix Agent, OpenBao, a model API, a cloud account or remote database.

The published experimental package [`@fundlix/pass@0.1.0-alpha.1`](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.1)
is available on npm `next`; the initial `latest` also points to this alpha,
not a stable release. Its original registry tarball SHA-256 is
`c5cd5b2130e10f32184c222d7fb1bbb41e2a36526bad55cf39c5a38f5cdc8cc6`.
An independent anonymous cold installation and synthetic SDK, CLI and local
stdio MCP execution were verified. Pin the exact package version; never use a
staging placeholder. The package excludes the source checkout examples and
tests. See [installed and local package qualification](mcp-stdio.md) and the
[release process](../NPM-PUBLISHING.md).

已发布的 alpha 只支持虚构合成数据。当前 main 的后续实验与 npm 已发布制品
不是一回事，不能默认等同于已发布能力。

| Path / 路径 | Evidence / 边界 |
| --- | --- |
| Ordinary memories, ledger records, policies and references | Synthetic typed, versioned records and explicit local export/import. [Core contract](records-and-sync.md). |
| Cross-assistant memory | Read-only synthetic conversation extraction preview, explicit selected memory briefing and opt-in one-record stdio MCP. Manual handoff in the published package. The separately published [DSH plugin](../integrations/dsh/README.md) provides local Linux encrypted text and opt-in, time-limited sharing. [DSH scope and limits](dsh-1.0-review.zh-CN.md). No automatic sync. [Conversation contract](conversation-import.md), [MCP](mcp-stdio.md). |
| Current source experiments | Source-only selected original-byte and conversation retention, protected fixture key lifecycle, verified original-to-fact link recovery, selected archive metadata; task handoff is now a synthetic unpublished SDK/CLI candidate. These experiments remain separate from the initial published alpha and are not real-data security qualification. See the roadmap links below. |
| Core preview and private files | The core preview has no qualified production vault, real personal-data mode, hosted sync, actual OCR or end-to-end Agent integration. |

**Never use real names, private memories or histories, account credentials,
keys, statements, bills, policies or personal documents in these paths, even
by relabeling them as fixtures.** Synthetic markers are not a privacy
classifier. The CLI and MCP keys are publicly derivable, and the injected SDK
fixture-key provider is not qualified for personal data. [Full security and
operating limitations](security.md) distinguish encryption, local permission
checks, actual identity and backup/recovery.

## Source fixture flow / 源码合成操作

Qualified host: Node.js 24.24.0 on a local Linux filesystem with ordinary
permissions, same-directory hard links and directory fsync. No third-party
runtime dependencies, database, account or model call.

In a fresh source checkout:

```sh
npm test
node src/cli.mjs --help
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo init \
  < examples/fixture-members.json
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo create \
  < examples/fixture-memory.json
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo list \
  < examples/fixture-list.json
node src/cli.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo verify
```

The fixture has one active record, one version and one recorded operation.
A new directory must not already exist; no automatic overwrite or migration.
A later independent read verifies the original ID and revision. For an installed
package rather than the source tree, follow the [package guide](mcp-stdio.md).
For a selected memory handoff, the existing
[source demo](../examples/demo-startup-briefing.md) is a shorter disposable fixture example with a read-only briefing.

## Design principles / 设计原则

1. **Security and storage:** authenticated encryption, injectable fixture
   provider, immutable local generations, owner binding, compare-and-swap and
   receipt readback. Real key management, identity, rotation, retention and
   incident recovery are separate qualifications.
2. **Domain records:** typed memories, ledger events, policies and references
   preserve source, member, revisions, dates and exact monetary minor units.
   Credentials/passwords are a separate privileged domain, not ordinary records.
3. **Data service:** validated create/read/list/update/tombstone, selected
   export, preview and atomic import/conflict detection. Success needs durable
   readback; no background sync or implicit overwrite.
4. **Host interfaces:** SDK, CLI and selected local stdio MCP share the record
   service. Selected JSON/Markdown handoff is data, not executable instructions.
   Additional MCP, GUI, OCR and Agent integrations are separate adapters.

## Roadmap / 路线图

- [#1](https://github.com/hpoenixf/fundlix-pass/issues/1): independent local
  records, portability, conflict and receipt contract.
- [#2](https://github.com/hpoenixf/fundlix-pass/issues/2) (closed foundation):
  [conversation extraction and explicit selected commit](conversation-import.md#confirm-a-selected-subset-through-the-existing-record-service)
  with [receipt-bound rollback](conversation-import.md#explicit-rollback-of-newly-created-selected-memories).
  Source-only [selected archive retention](conversation-fixture-retention-experiment.md)
  does not qualify real history access or automatic recall.
- [#3](https://github.com/hpoenixf/fundlix-pass/issues/3): Pass Connect,
  [manual selected briefing](records-and-sync.md#manual-cross-agent-startup-briefing)
  and [explicit memory confirmation](records-and-sync.md#confirm-a-current-unverified-memory);
  unpublished synthetic SDK/CLI candidate [#57 task handoff](task-handoff-experiment.md). No claim of
  vendor support or automatic synchronization.
- [#4](https://github.com/hpoenixf/fundlix-pass/issues/4): owner-reviewed
  document extraction, [source-only raw fixture retention](financial-original-fixture-experiment.md),
  [#54 protected association cold recovery](financial-link-v2-contract-draft.md)
  and [#53 selected archive metadata](archive-choices-experiment.md).
  No actual OCR, issuer authentication, or production-document qualification.
- [#5](https://github.com/hpoenixf/fundlix-pass/issues/5): lightweight
  [references](records-and-sync.md#lightweight-reference-records-synthetic-only),
  including current-source CLI search. Selected Markdown export
  [#56](https://github.com/hpoenixf/fundlix-pass/issues/56) remains separate.
- [#55](https://github.com/hpoenixf/fundlix-pass/issues/55): security
  qualification for ordinary data. The
  [protected fixture key experiment](protected-fixture-key-experiment.md)
  and [immutable envelope file](protected-fixture-key-file-experiment.md)
  are synthetic source evidence, not real authentication.
- [#6](https://github.com/hpoenixf/fundlix-pass/issues/6): a separate,
  later privileged-password/credential milestone. OpenBao may be an optional
  provider; Pass does not require or replace it. Ordinary export, logs and
  model context must never become an unauthorized secret channel.

See [all open issues](https://github.com/hpoenixf/fundlix-pass/issues?q=is%3Aissue+is%3Aopen)
and the [contribution guide](../CONTRIBUTING.md). Existing Verify runs
`npm test` on qualified Linux/Node, including offline package/cold-consumer
checks. Package publication remains separately approved and verified.
