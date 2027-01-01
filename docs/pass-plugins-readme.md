# Pass Plugins for Codex and OpenCode

**Use your own working preferences in a new coding-agent session without repeating them each time.**

[Host installation guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md) · [中文说明](#简体中文) · [Product website](https://fundlix.net/pass/en/) · [GitHub Star](https://github.com/hpoenixf/fundlix-pass) · [npm 1.2.2](https://www.npmjs.com/package/@fundlix/pass-plugins/v/1.2.2)

Suppose you like code reviews to start with a minimal reproduction, while
weekly reports should start with conclusions. Keep those two short preferences
in one local encrypted vault, and choose the relevant one for the current
coding session. You can use the same local vault with Codex CLI or OpenCode;
nothing is automatically imported from a previous conversation.

## What can I do?

- Save, search, update and back up short reusable records locally. This does not
  require a model account or Fundlix Agent.
- Start a fresh code-review session with your usual convention, without bringing
  along yesterday's findings.
- Use Codex or OpenCode independently. Each request is reviewed and approved
  by the local user before a selected record can be read once.

<a name="published-linux-adapters"></a>
<a name="install-and-enable"></a>

## Start here

The published `@fundlix/pass-plugins@1.2.2` includes both adapters and the local
`fundlix-pass-memory` CLI. Use the
[official host setup guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#install-and-enable)
to install under a fresh test account, with Node 24.24.0+ within 24.x,
keyutils, util-linux and systemd password tools. Start with a fictional
TypeScript preference. Check the local CLI version and environment, save the
record and read it back before trying a coding session.

<a name="codex-cli"></a>
<a name="opencode-206"></a>
<a name="opencode-1196"></a>

| Which assistant do you use? | Start here |
| --- | --- |
| Codex CLI 0.180.0 | [Install and first session](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#codex-cli) |
| OpenCode 2.0.6 | [Directory plugin guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#opencode-206) |
| OpenCode 1.19.6 | [File plugin guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#opencode-1196) |

For the first local check after following the installation section:

```sh
fundlix-pass-memory --version
fundlix-pass-memory doctor
```

Expected version: 1.2.2. In a supported test environment, the doctor reports
the local prerequisites. The doctor does not establish that model delivery
has occurred. Use the guide for actual host setup and read-back.

## 简体中文

**换个代码助手，不必再交代一遍工作习惯。**

把「审查先给最小复现」「代码示例用 TypeScript」或「周报先给结论」等可重新
创建的低敏短文字留在本机。打开新的 Codex 或 OpenCode 会话时，选择一条合适
的记录。本地管理无需模型账号、API Key 或 Fundlix Agent。

这个 npm 包包含两个宿主适配器和本地记忆 CLI，不需要先装 `@fundlix/pass` SDK
或 DSH Pass。

- [Codex CLI 安装及首次会话](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#codex-cli)
- [OpenCode 2.0.6 安装](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#opencode-206)
- [OpenCode 1.19.6 安装](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md#opencode-1196)
- [完整安装、备份及排查手册](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md)

## Platforms and limits / 平台与使用边界

Linux x64 is the published host qualification. Apple Silicon is a separate
[source installation preview](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/mac-desktop.md), not a fully
qualified Mac release; Intel Mac and Windows are unsupported. Use a trusted
single-user machine and fictional, recreatable low-sensitivity text. No
independent security audit. Do not store passwords, private conversations,
financial records or other sensitive material. Sharing is disclosure; clearing
a grant stops future reads and cannot retrieve existing transcripts, model
context, provider copies or tool data. No automatic chat-history import,
cloud sync or guarantee a model follows a preference.

<a name="dsh-and-shutdown"></a>
<a name="upgrade-and-rollback"></a>
<a name="host-acceptance"></a>
[Original detailed host guide: DSH, shutdown, upgrade, rollback and acceptance](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/private-hosts.md)

[Independent DSH integration](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/README.md) ·
[Core SDK synthetic preview](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/core-quickstart.md) ·
[1.2.2 release](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.2.2) ·
[MIT License](https://github.com/hpoenixf/fundlix-pass/blob/main/LICENSE)
