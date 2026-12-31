# Fundlix Pass

[Linux private memory · Codex and OpenCode plugins 1.0.0](docs/private-hosts.md)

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

**Using DeepSeek Harness?** [English first-session quickstart](docs/dsh-first-session.en.md) · [完整中文安装指南](integrations/dsh/README.md)
for a Linux encrypted text vault. Sharing a single record with DSH Web
0.4.0-rc.2 requires terminal approval and a session selection. Use only
low-sensitivity text. Revocation affects future context, and copies may
remain in history. This separate package has no independent security audit.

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

For the Linux Codex and OpenCode preview, run `./node_modules/.bin/fundlix-pass-plugins NEW_DIRECTORY`
and follow the [host setup and limitations](docs/private-hosts.md). Use only invented records.
The [installed fixture guide](docs/mcp-stdio.md) covers the separate synthetic SDK and MCP.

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
