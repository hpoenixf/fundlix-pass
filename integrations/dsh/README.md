# DSH Pass

**Start a new DeepSeek Harness conversation without explaining yourself all over again.**

[简体中文](#简体中文) · [Website](https://fundlix.net/pass/en/) · [First-session guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/dsh-first-session.en.md) · [GitHub Star](https://github.com/hpoenixf/fundlix-pass) · [npm 1.2.2](https://www.npmjs.com/package/@fundlix/dsh-pass/v/1.2.2)

DSH Pass is a local-first memory companion for DeepSeek Harness (DSH).
Instead of repeating your coding preferences, writing style, or project
conventions in each new chat, keep short reusable notes in one place. Choose
the relevant note when you start a session; change it once when your preference
changes. The other notes stay on your machine.

For example, ask two separate DSH conversations to review the same code.
Keep “start with a minimal reproduction, then suggest a fix” as your reusable
review convention. In the next conversation choose that convention, not the
previous review's conclusions.

### What can I do with it?

| Your situation | What DSH Pass adds |
| --- | --- |
| You ask for code examples every day | Keep a preference such as “TypeScript examples, with one minimal test” and choose it for a new session. |
| You switch between reporting and programming | Keep separate notes for conclusion-first reports and code conventions, then choose the one relevant to the task. |
| You want to keep your own context outside the chat | Find, edit, back up and restore short records in the local encrypted vault; managing them does not require DSH or a model account. |

**Save once → find or edit → choose for a session → reuse.** DSH Pass is
not an automatic conversation-history importer. You decide what to retain and
what to share. The plain-text note mode is for public work conventions; the
separate encrypted vault is for low-sensitivity, recreatable text.

### Try one reusable preference

Published package: **`@fundlix/dsh-pass@1.2.2`**. Use a dedicated empty test
account on trusted Linux x64, Node.js 24.24.0 (24.x), and npm. Install in a new
directory. The optional demo below writes a fictional, non-sensitive **plain-text** note.
For encrypted local record management and the first session, use the guided
exercise linked immediately below; it includes creating, searching and reading
back a fictional record before any sharing.

```bash
npm install --ignore-scripts --no-audit --no-fund @fundlix/dsh-pass@1.2.2
./node_modules/.bin/fundlix-dsh-memory --version
./node_modules/.bin/fundlix-dsh-memory doctor
printf '%s\n' 'Prefer TypeScript examples with one minimal test.' | ./node_modules/.bin/fundlix-dsh-note save demo-style
./node_modules/.bin/fundlix-dsh-note show demo-style
```

You should see version 1.2.2 and the saved sentence. No model or API key is
required for this local example. If the alias already exists, choose a fresh
one instead of overwriting it. The [full guide](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#独立明文模式仅供可公开的工作偏好)
shows how to connect this note to DSH itself.

**Try the encrypted vault and bring a record into DSH.** Follow the
[English first-session guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/dsh-first-session.en.md)
for the encrypted mode. In the qualified DSH Web 0.4.0-rc.2 environment,
request a record, review it in your terminal, then select it in the requesting
session. A selected record may be included in future model context; this does
not guarantee that the model follows it.

## 简体中文

**换个对话，不必重新介绍自己。**

DSH Pass 是 DeepSeek Harness 的本地记忆伙伴。你可以把反复使用的语言、
代码风格、写作习惯和公开的项目约定记下来，下次开对话时选择需要的一条。
想改偏好，只改这条记录，不需要翻找一连串旧对话。

比如你想用两个 DSH 会话独立审查同一段代码。把「先给最小复现，再给修复建议」存成一条工作约定。下次新开会话，只选择这条约定，不把上一轮审查报告也带进去。

- **记住工作习惯：** 写代码时优先 TypeScript，回答附最小测试。
- **切换不同任务：** 写周报时先给结论，做代码时使用另一条约定。
- **保留自己的上下文：** 在本机查找、修改、备份和恢复记录；单独管理本地库不需要 DSH、模型账号或 API Key。

### 三个入口，各自解决一个问题

| 入口 | 适合什么 |
| --- | --- |
| `fundlix-dsh-note` | 可公开、可发送给模型的短便签 |
| `fundlix-dsh-memory` | 本地加密短记录的管理、备份和恢复 |
| DSH Web 插件 | 为当前会话选择需要的记录，不自动导入整库 |

第一次试用，请按上面的示例，在独立测试账号中保存一条虚构偏好，
再用 `show` 读回。想让 DSH 使用它，可以按下面的教程接入原生插件。
不必安装 Fundlix Agent，也不需要使用其他 Fundlix 产品。

[中文完整安装、首次分享和恢复指南](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md) · [产品官网](https://fundlix.net/pass/) · [英文首次会话教程](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/dsh-first-session.en.md)

## Current support / 当前支持

- Linux x64 is the qualified platform; the full DSH Web 0.4.0-rc.2 flow uses Node 24.24.0+ within 24.x. Node 26 support for local management is separate. Apple Silicon is a [source-install preview](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/mac-desktop.md), not a fully qualified Mac release; Intel Mac and Windows are not supported.
- Use trusted single-user local storage and low-sensitivity, recreatable text only. No independent security audit. No password, secret, financial or regulated material, no automatic cloud sync or automatic memory extraction.
- Plain-text notes are not encrypted. For vault recovery, keep an independently verified encrypted backup. Sharing means disclosure: clearing a session stops future attachment but does not retrieve text already copied, sent or retained by a provider. Never assume a selected record was actually used in a model answer.

## Guides / 完整手册

The full operational reference is maintained separately so this package page
can stay focused on first use. 所有详细安装、兼容性、升级、恢复和排查步骤见下列原有章节。

<a name="私人记忆--linux-本地版-100"></a>
<a name="私人记忆--linux-本地版-122"></a>
<a name="单独使用加密库"></a>
- [本地加密库安装、管理](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#单独使用加密库)
<a name="恢复演练"></a>
- [备份与恢复演练](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#恢复演练)
<a name="从-010-alpha6-升级"></a>
<a name="升级"></a>
- [升级与兼容版本](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#升级)
<a name="按会话分享给-dsh"></a>
- [DSH 当前会话接入](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#按会话分享给-dsh)
<a name="排查问题"></a>
- [问题排查](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#排查问题)
<a name="保护范围和恢复边界"></a>
- [保护范围和恢复边界](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#保护范围和恢复边界)
<a name="独立明文模式仅供可公开的工作偏好"></a>
<a name="管理和迁移"></a>
- [公开工作便签和迁移](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#独立明文模式仅供可公开的工作偏好)
<a name="可选虚构记忆演示请用另一个终端"></a>
<a name="从源码验证两个入口"></a>
<a name="手动试用"></a>
<a name="p0--mcp-实时读取"></a>
<a name="p1--原生插件和启动摘要"></a>
- [合成演示与开发验证](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/GUIDE.zh-CN.md#从源码验证两个入口)

[Release 1.2.2](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.2.2) · [MIT license](https://github.com/hpoenixf/fundlix-pass/blob/main/LICENSE)

DSH Pass is an independent Fundlix open-source integration, not an official DeepSeek product.
