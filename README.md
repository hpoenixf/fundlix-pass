# Fundlix Pass

**AI 时代的个人数据同步与保护 · Personal data sync and protection for the AI era**

> 你的数据，应该跟着你，而不是跟着 AI。
>
> Your data should follow you, not your AI.

Fundlix Pass is an independent, local-first Personal Data Passport. Memories, household financial records and insurance records belong to their owner, not a particular model or Agent. Passwords and credentials are a separate, privileged security domain.

**Current status / 当前状态:** Published experimental alpha, synthetic-only / 已发布 alpha 实验预览，仅合成数据。 The independent record and portable synchronization paths have synthetic local tests; security review and real key management are not complete. The preview includes read-only synthetic conversation extraction, a one-record local stdio MCP adapter, and explicitly selected synthetic memory briefings for manual cross-Agent handoff. MIT-licensed source; [`0.1.0-alpha.1`](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.1) is publicly available on npm `next`, with independently verified registry artifact integrity, a clean cold installation, and synthetic SDK, CLI and stdio MCP execution. The initial publication also points `latest` at this alpha; that does not make it a stable or production release. No production vault, real personal-data mode, remote sync backend or Agent integration yet.

**npm 首版已公开：** `0.1.0-alpha.1` 已发布到 `next`，官方制品完整性、匿名冷安装及 SDK、CLI、stdio MCP 的合成入口已独立核验。首发时 `latest` 也指向该 alpha，但这不代表稳定或生产可用。真实个人资料、凭据保护和生产安全尚未完成资格验收。

**Safety / 安全限制:** The mandatory synthetic mode and fixture labels are not a personal-data classifier. Do not supply actual names, private memories or conversations, passwords, keys, financial records, authentic bills or policies, even by relabeling them as fixtures. The CLI and MCP use a publicly derivable demonstration key with **no real confidentiality guarantee**. The SDK's injectable fixture key provider is not qualified for real-data protection.

**仅实验合成数据，禁止真实资料。** 不得把真实姓名、对话、记忆、账号密码、密钥、家庭账单或保单伪装为 fixture；这些标记不是隐私分类器。CLI/MCP 的演示密钥公开可推导，不能保护真实资料。SDK 密钥管理、授权与生产安全尚未完成独立资格验收。

[Developer docs](https://fundlix.net/developers/pass/) · [开发者文档](https://fundlix.net/zh-CN/developers/pass/)

## Try the synthetic core / 免 Key 的合成体验

The source-checkout commands below and the installed synthetic preview use the same service (fixture examples and tests are not shipped in the package). Use Node.js 24.24.0 on a local Linux filesystem supporting ordinary file permissions, same-directory hard links and directory fsync. No third-party runtime dependencies, cloud account, database, model API or dependency installation.

只需 Node.js 24.24.0。本次仅验收 Linux 本地合成数据；不要输入真实个人资料、密码、密钥、账单或保单原件。

### npm preview / npm 实验预览

Install the verified public alpha in a new empty local consumer project. Pin the exact version; do not use an npm staging placeholder or treat `latest` as a stable release. Only use invented synthetic data, never real personal data or credentials.

在新的空本地项目安装已经公开并核验的 alpha，固定确切版本；不要使用 npm 暂存占位版本，也不要把 `latest` 当成稳定版。仅限虚构合成数据，禁止真实资料和凭据，不代表生产可用。

```sh
npm install --save-exact --ignore-scripts --no-audit --no-fund @fundlix/pass@0.1.0-alpha.1
./node_modules/.bin/fundlix-pass --help
```

See the SDK, CLI and actual local stdio protocol examples in [the offline package guide / 离线安装及示例](docs/mcp-stdio.md). Use an explicit, disposable synthetic vault only. The source checkout below is another way to run the same fixture operations.

### Source checkout / 源码目录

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

After the first creation, `verify` reports one active record, one version and one recorded operation. Reopen the same vault with a separate CLI process to read the same ID and revision. The new directory must not already exist; no implicit overwrite or migration. The CLI's published demonstration key is **not a real encryption key-management solution**.

[Record and synchronization contract / 记录与同步协议](docs/records-and-sync.md) · [Security and operating limits / 安全与使用边界](docs/security.md) · [Conversation import preview / 对话导入预览](docs/conversation-import.md) · [Local read-only MCP / 本地只读 MCP](docs/mcp-stdio.md)

## Architecture and design principles / 架构与设计原则

1. **Security and storage / 安全与存储:** a standard authenticated-encryption envelope, an injected key-provider interface and immutable local generations. Owner binding, durable compare-and-swap and receipt readback are explicit. Real key management, identity, rotation, retention and incident recovery remain separate qualifications.
2. **Domain records / 领域记录:** typed ordinary memories, ledger events and insurance policies. Preserve provenance, member, revision, amounts and dates. Credentials and passwords are not ordinary memories or a supported record kind.
3. **Data service / 数据服务:** validated create, read, list, update, tombstone, selected export, preview and atomic import with conflicts. A durable receipt exists only after the original local commit is verified. Sync is an explicit file exchange, not a background service.
4. **Host interfaces / 接入层:** the current zero-dependency SDK, CLI and explicitly selected read-only stdio MCP share the exact service in one synthetic-only npm preview candidate. The same service can produce a bounded, read-only JSON/Markdown startup briefing from selected current synthetic memories. Additional MCP tools, optional GUI, OCR and Agent integration are separate adapters, not alternative storage owners.

Keep the project independently usable without Fundlix Agent, OpenBao, a model API, cloud account or remote database. Use a public, documented, versioned portable record contract; do not claim compatibility or external-service availability without verification.

## Roadmap / 当前范围与后续

- [#1 P0](https://github.com/hpoenixf/fundlix-pass/issues/1): ordinary locally stored records, explicit export/import and receipt foundations (this candidate is synthetic-only).
- [#2](https://github.com/hpoenixf/fundlix-pass/issues/2): memory/conversation import; normalized archive and read-only preview plus an [explicit synthetic selected-memory commit](docs/conversation-import.md#confirm-a-selected-subset-through-the-existing-record-service) using the original atomic receipt. [Explicit receipt-bound selected rollback](docs/conversation-import.md#explicit-rollback-of-newly-created-selected-memories) uses ordinary atomic tombstones. Raw archive storage, semantic conflict resolution and Agent recall remain unimplemented.
- [#3](https://github.com/hpoenixf/fundlix-pass/issues/3): Pass Connect; one-record local read-only stdio MCP, offline package qualification and a [manual synthetic startup briefing](docs/records-and-sync.md#manual-cross-agent-startup-briefing) with [explicit confirmation of unverified memories](docs/records-and-sync.md#confirm-a-current-unverified-memory); no vendor integration or automatic sync.
- [#4](https://github.com/hpoenixf/fundlix-pass/issues/4): owner-reviewed document/OCR extraction.
- [#5](https://github.com/hpoenixf/fundlix-pass/issues/5): lightweight knowledge collection.

Privileged secrets are a [separate security milestone #6](https://github.com/hpoenixf/fundlix-pass/issues/6) and require vetted key management and authorization before implementation or use. OpenBao may eventually be an optional server key provider; Pass does not require or replace it. Ordinary exports, logs and model context must never become an unauthorized secret channel. There is no claim of such production qualification yet.

Never commit actual personal records, credentials or raw financial documents. Tests use invented fixture data only.

## Contribution checks / 开发验证

[Contribution guide / 贡献指南](CONTRIBUTING.md) · Find a starter issue, fork, and verify your first source change.

Run `npm test` with Node.js 24.24.0 on Linux before opening a PR. The single GitHub Actions **Verify** job runs the same synthetic tests on pull requests targeting main and main-branch pushes, cancels superseded runs on the same PR/ref, and includes the existing offline package/cold-consumer checks. No model calls, database, external credentials, container or automatic publishing workflow; publication requires independent release approval and registry readback.

使用已资格验证的 Linux + Node.js 24.24.0 一档即可；不需额外 npm pack、安装第三方依赖或付费服务。实际平台与个人数据安全资格保持独立。
