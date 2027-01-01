# Pass: capabilities and roadmap / 当前能力与路线图

[README (English)](../README.md) · [中文](README.zh-CN.md) ·
[Security limits](security.md) · [Contribution guide](../CONTRIBUTING.md)

## Published package versus current source / 已发布与源码

Pass is an independent, local-first Personal Data Passport. Its purpose is
to let owners carry select personal records between AI tools, without requiring
Fundlix Agent, OpenBao, a model API, a cloud account or remote database.

The current published general-purpose preview is
[`@fundlix/pass@0.1.0-alpha.2`](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.2)
(`next`); `latest` still points to the initial alpha.1, not a stable
release (registry tags checked 2027-01-01). Pin the exact version. The
[alpha.2 release](https://github.com/hpoenixf/fundlix-pass/releases/tag/v0.1.0-alpha.2)
records expected tarball SHA-256
`845c243c483ee09901276c44c99230520c0d191ce30df6ad75264e6ea4b14150`.
Its tagged manifest includes the SDK, synthetic CLI and local stdio MCP,
plus the separate Linux private-memory CLI and adapter generator. The
published host adapters also have their own 1.2.2 releases; see the table.
Package availability alone does not establish compatibility with a named
client or qualify real personal data.

The original [alpha.1 package](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.1)
remains a historical evidence point: registry tarball SHA-256
`c5cd5b2130e10f32184c222d7fb1bbb41e2a36526bad55cf39c5a38f5cdc8cc6`,
independent anonymous cold installation and synthetic SDK/CLI/stdio checks.
Do not apply that receipt to a different version. See
[installed and local package qualification](mcp-stdio.md) and the
[release process](../NPM-PUBLISHING.md).

通用 SDK、CLI 和 MCP 仍是仅限虚构合成数据的 alpha；独立私人记忆宿主插件
按自己公布的版本和平台验收范围使用。源码、发布制品、实机验证分别记录。

| Path / 路径 | Evidence / 边界 |
| --- | --- |
| Ordinary memories, ledger records, policies and references | Synthetic typed, versioned records and explicit local export/import. [Core contract](records-and-sync.md). |
| Cross-assistant synthetic memory | Read-only synthetic conversation extraction preview, explicit selected memory briefing and opt-in one-record stdio MCP. Alpha.2 ships manual selected task handoff through SDK and CLI; not a vendor integration. [Conversation contract](conversation-import.md), [MCP](mcp-stdio.md), [task handoff](task-handoff-experiment.md). No automatic sync. |
| DSH Web native plugin | [@fundlix/dsh-pass 1.2.2](https://www.npmjs.com/package/@fundlix/dsh-pass/v/1.2.2), independently published. DSH Web 0.4.0-rc.2, trusted single-user local Linux x64: owner-reviewed, time-limited sharing of low-sensitivity recreatable text. Apple Silicon is a temporary-home, fictional-data source preview; [current release and limits](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.2.2). |
| Codex CLI / OpenCode native plugins | [@fundlix/pass-plugins 1.2.2](https://www.npmjs.com/package/@fundlix/pass-plugins/v/1.2.2), shared local private-memory implementation, one-read grants; [host guide](private-hosts.md). Same Linux / Mac-preview scope. This is not stdio MCP client qualification; already disclosed text may remain in the host. |
| Additional source experiments | Selected original-byte and conversation retention, protected fixture key lifecycle, verified original-to-fact link recovery and selected archive metadata are tracked independently in the roadmap. Their synthetic/source evidence is not real-data security qualification. Do not infer publication or platform acceptance from a source experiment. |
| Core preview and private files | The core preview has no qualified production vault, real personal-data mode, hosted sync, actual OCR or end-to-end Agent integration. |

**Never use real names, private memories or histories, account credentials,
keys, statements, bills, policies or personal documents in the synthetic core,
even by relabeling them as fixtures.** The separate native plugins are limited
to low-sensitivity, recreatable text on qualified trusted hosts; never use
passwords, keys or financial documents, and use only fictional data in the Mac
source preview. Synthetic markers are not a privacy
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
  alpha.2 synthetic SDK/CLI [#57 task handoff](task-handoff-experiment.md).
  Published native host plugins have their own version and scope; general
  MCP compatibility with a named client is tracked separately. Claude Code 2.1.358 Linux x64/alpha.2 has
  [actual configuration, discovery and removal evidence](mcp-stdio.md#named-client-first-use-evidence-claude-code);
  selected-record consumption by Claude Code is UNKNOWN (see [#111](https://github.com/hpoenixf/fundlix-pass/issues/111)). No automatic synchronization.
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
