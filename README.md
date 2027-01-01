# Fundlix Pass

**Share one memory with the AI session you choose.**

[简体中文](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/README.zh-CN.md) · [Website](https://fundlix.net/pass/en/) · [Developer docs](https://fundlix.net/developers/pass/) · [⭐ Star on GitHub](https://github.com/hpoenixf/fundlix-pass) · [Contribute](https://github.com/hpoenixf/fundlix-pass/blob/main/CONTRIBUTING.md)

**Reading this on npm under `@fundlix/pass`?** This package is the independent experimental core SDK, CLI and MCP for synthetic record and context-handoff workflows. [Start with the installed SDK quickstart](docs/core-quickstart.md). For use with a coding assistant, choose its separately published adapter in the table below.

You want Codex to use TypeScript in examples. You also have a writing preference for weekly reports. Keep both in one encrypted local vault. When Codex requests access, select the first record, review the session and full text in your terminal, then type `SHARE`. The second record stays in the vault. Choose again when you switch to OpenCode or DeepSeek Harness.

**Try it with two fictional preferences.** Decline the first request, then approve a new one. Check what reaches the session and try reusing the grant in another session. Local vault management works without a model account or Fundlix Agent.

## Choose your assistant

**1.2.2 supports Linux x64 and offers an [Apple Silicon source preview](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/mac-desktop.md).**
On macOS, use fictional data in a temporary home on local APFS. Run
`fundlix-pass-memory setup` or `fundlix-dsh-memory setup` to compile the
shared Swift service locally. Run `doctor`, then keep `serve` open for sharing.
No prebuilt Mac binary or automatic installer is included.

DSH, Codex and OpenCode share the local private-memory implementation. Install only
the adapter you need; the general SDK and MCP remain separate experiments.

| Entry point | Published version | Get started |
| --- | --- | --- |
| DeepSeek Harness (DSH Web) | [1.2.2](https://www.npmjs.com/package/@fundlix/dsh-pass/v/1.2.2) | [First session](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/dsh-first-session.en.md) · [中文教程](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/README.md) |
| Codex CLI / OpenCode | [1.2.2](https://www.npmjs.com/package/@fundlix/pass-plugins/v/1.2.2) | [Independent package guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/pass-plugins-readme.md) |
| General SDK / CLI / MCP | [0.1.0-alpha.2](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.2) | [Core quickstart](docs/core-quickstart.md) |

The published host adapters target trusted, single-user Linux machines (DSH Web
0.4.0-rc.2, Codex CLI 0.180.0, OpenCode [2.0.6](docs/private-hosts.md#opencode-206) and 1.19.6). Store a fictional preference in
the encrypted local vault, approve it yourself in the terminal, and let the
requesting session read only that selected record. No model or account is
needed for local vault management. DSH can reuse a selection during its grant
window; Codex and OpenCode grants are one-read. Clearing stops future reads,
not copies already in model context or history. Use low-sensitivity,
recreatable text only; no independent security audit or claim of hostile-host
isolation. [macOS native support is in progress](https://github.com/hpoenixf/fundlix-pass/issues/93);
physical lock, sleep across expiry and system restart remain unverified on Mac.

> **Default SDK and MCP · experimental alpha · synthetic data only.** Never use real names,
> private conversations or memories, bills, policies, passwords or keys,
> even relabeled as fixtures. The CLI/MCP demonstration key is publicly
> derivable and does not protect personal data. Real key management,
> authorization, private-file protection and production use are not qualified.

<a name="try-the-synthetic-core--免-key-的合成体验"></a>

## Try it

Qualified environment: Linux local filesystem, Node.js **24.24.0**.

<a name="source-checkout--源码目录"></a>

### Try the source demo

In a fresh source checkout, run:

```sh
node examples/demo-startup-briefing.mjs
```

It creates two invented memories, selects one, and prints the same briefing
in JSON and Markdown. The other memory stays out. No model or signup is needed.
This is a manual source demo, not a vendor connection, and is not shipped in npm.

<a name="npm-preview--npm-实验预览"></a>

### Install the published alpha

In a new empty local project:

```sh
npm init -y
npm install --save-exact --ignore-scripts --no-audit --no-fund @fundlix/pass@0.1.0-alpha.2
./node_modules/.bin/fundlix-pass --help
```

For the published coding-agent plugins, use the separate package and [host setup guide](docs/private-hosts.md).
**Building your own agent?** Follow the [independent SDK quickstart](docs/core-quickstart.md) to create two fictional preferences and export one selected briefing in identical JSON and Markdown. The [installed fixture guide](docs/mcp-stdio.md) covers the synthetic MCP path. Both run offline without a model account.

<a name="architecture-and-design-principles--架构与设计原则"></a>
<a name="roadmap--当前范围与后续"></a>

## Learn more

[DSH installation and recovery](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/README.md) · [1.2.2 release and current limits](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.2.2) · [Historical DSH 1.0 review (中文)](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/dsh-1.0-review.zh-CN.md)

[What's available and what's next](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/project-status.md) ·
[Record contract](docs/records-and-sync.md) ·
[Security limits](docs/security.md) ·
[Open issues](https://github.com/hpoenixf/fundlix-pass/issues)

<a name="contribution-checks--开发验证"></a>

## Contribute

[Find your first issue and run the checks](https://github.com/hpoenixf/fundlix-pass/blob/main/CONTRIBUTING.md).

[MIT license](LICENSE)
