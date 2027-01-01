# Fundlix Pass

**Personal data sync and protection for the AI era.**

> Your data should follow you, not your AI.

[简体中文](docs/README.zh-CN.md) · [Website](https://fundlix.net/pass/en/) · [Developer docs](https://fundlix.net/developers/pass/) · [⭐ Star on GitHub](https://github.com/hpoenixf/fundlix-pass) · [Contribute](CONTRIBUTING.md)

Switching AI assistants shouldn't mean introducing yourself from scratch. Pass
is an independent, local-first tool for portable personal records. The goal:
organize your memories, investment statements and insurance policies once,
then choose what another assistant receives.

- **Carry selected memory across assistants.** Try a manual JSON/Markdown
  handoff instead of sharing an entire history.
- **Keep records portable.** Explicitly export and import selected fixture
  records, retaining their source and revision.
- **Stay independent.** No third-party runtime dependencies, model API,
  cloud account or Fundlix Agent required.

## Choose your assistant

**1.2.1 supports Linux x64 and offers an [Apple Silicon source preview](docs/mac-desktop.md).**
On macOS, use fictional data in a temporary home on local APFS. Run
`fundlix-pass-memory setup` or `fundlix-dsh-memory setup` to compile the
shared Swift service locally. Run `doctor`, then keep `serve` open for sharing.
No prebuilt Mac binary or automatic installer is included.

DSH, Codex and OpenCode share the local private-memory implementation. Install only
the adapter you need; the general SDK and MCP remain separate experiments.

| Entry point | Published version | Get started |
| --- | --- | --- |
| DeepSeek Harness (DSH Web) | [1.2.1](https://www.npmjs.com/package/@fundlix/dsh-pass/v/1.2.1) | [First session](docs/dsh-first-session.en.md) · [中文教程](integrations/dsh/README.md) |
| Codex CLI / OpenCode | [1.2.1](https://www.npmjs.com/package/@fundlix/pass-plugins/v/1.2.1) | [Install both adapters from one package](docs/private-hosts.md) |
| General SDK / CLI / MCP | [0.1.0-alpha.2](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.2) | [Synthetic preview](#npm-preview--npm-实验预览) |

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
The [installed fixture guide](docs/mcp-stdio.md) covers the synthetic SDK and MCP.

<a name="architecture-and-design-principles--架构与设计原则"></a>
<a name="roadmap--当前范围与后续"></a>

## Learn more

[DSH installation and recovery](integrations/dsh/README.md) · [DSH support and limits (中文)](docs/dsh-1.0-review.zh-CN.md)

[What's available and what's next](docs/project-status.md) ·
[Record contract](docs/records-and-sync.md) ·
[Security limits](docs/security.md) ·
[Open issues](https://github.com/hpoenixf/fundlix-pass/issues)

<a name="contribution-checks--开发验证"></a>

## Contribute

[Find your first issue and run the checks](CONTRIBUTING.md).

[MIT license](LICENSE)
