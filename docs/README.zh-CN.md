# Fundlix Pass

**AI 时代的个人数据同步与保护**

> 你的数据，应该跟着你，而不是跟着 AI。

[English](../README.md) · [产品官网](https://fundlix.net/pass/) · [开发者文档](https://fundlix.net/zh-CN/developers/pass/) · [⭐ GitHub Star](https://github.com/hpoenixf/fundlix-pass) · [参与贡献](../CONTRIBUTING.md)

每换一个 AI，难道都要从第一天开始介绍自己？Pass 是独立、本地优先的个人
数据工具。我们希望你只整理一次记忆、投资账单和保单，再决定让另一个助手
了解哪些信息。

- **带着记忆换助手。** 尝试手动导出已选记忆的 JSON 或 Markdown，而非完整对话。
- **让资料可携带。** 明确选择合成记录导入导出，保留来源和版本。
- **保持独立。** 零第三方运行时依赖，不需要模型 API、云账号或 Fundlix Agent。

## 选择你的 AI 助手

**1.2.1 正式支持 Linux x64，Apple Silicon 提供[源码安装预览](mac-desktop.md)。**
Mac 仅在本地 APFS 的临时主目录测试虚构数据。安装任一插件后，运行
`fundlix-pass-memory setup` 或 `fundlix-dsh-memory setup`，从包内 Swift 源码编译共享授权服务。
用 `doctor` 检查环境，需要分享时在独立终端运行 `serve`。安装包不分发预编译组件。

DSH、Codex 和 OpenCode 共用本地私人记忆实现，按需安装；通用 SDK 与 MCP 仍是独立实验能力。

| 使用入口 | 已发布版本 | 开始体验 |
| --- | --- | --- |
| DeepSeek Harness（DSH Web） | [1.2.1](https://www.npmjs.com/package/@fundlix/dsh-pass/v/1.2.1) | [中文安装与首次分享](../integrations/dsh/README.md) · [English](dsh-first-session.en.md) |
| Codex CLI / OpenCode | [1.2.1](https://www.npmjs.com/package/@fundlix/pass-plugins/v/1.2.1) | [同一包安装两种插件](private-hosts.md)（英文） |
| 通用 SDK / CLI / MCP | [0.1.0-alpha.2](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.2) | [合成数据实验](#npm-preview--npm-实验预览) |

已发布的宿主插件适用于可信的单用户 Linux（DSH Web 0.4.0-rc.2、
Codex CLI 0.180.0、OpenCode [2.0.6](private-hosts.md#opencode-206) 和 1.19.6）。先在本地加密库记下一条虚构偏好，
由你亲自在终端确认，再让发起请求的会话读取这条记录。本地管理无需模型或账号。
DSH 在授权有效期内可重复使用所选记录；Codex 和 OpenCode 每次授权只读一次。
撤销只阻止后续读取，已进入模型上下文或历史的副本可能保留。
OpenCode 2 用插件目录启动独立进程。读取时先在宿主权限框选仅允许一次，再在 Pass 表单确认交给当前模型。
仅试用可重新创建的低敏文字；暂无独立安全审计，不承诺隔离同账户恶意程序。
[macOS 原生支持正在推进](https://github.com/hpoenixf/fundlix-pass/issues/93)，
Mac 物理锁屏、休眠跨期和系统重启尚未验收。

> **Pass 核心库和 MCP 为实验 alpha，仅限合成数据。** 不得输入真实姓名、私人记忆或对话、
> 账单、保单、密码或密钥，即使改成 fixture 标签也不行。CLI/MCP 的
> 演示密钥公开可推导，不能保护个人资料。真实密钥管理、访问授权、
> 私人原件保护及生产安全尚未完成资格验收。

<a name="try-the-synthetic-core--免-key-的合成体验"></a>

## 试一试

已验证环境：Linux 本地文件系统、Node.js **24.24.0**。

<a name="source-checkout--源码目录"></a>

### 运行源码示例

在新克隆的源码目录中运行：

```sh
node examples/demo-startup-briefing.mjs
```

示例创建两条虚构记忆，明确选中其中一条，输出相同的 JSON 与 Markdown
简报。另一条不出现在结果中。无需模型或注册。这是手动源码演示，不是
连接真实 AI 平台，也不包含在 npm 包中。

<a name="npm-preview--npm-实验预览"></a>

### 安装已发布 alpha

在一个新的空本地项目中：

```sh
npm init -y
npm install --save-exact --ignore-scripts --no-audit --no-fund @fundlix/pass@0.1.0-alpha.2
./node_modules/.bin/fundlix-pass --help
```

[0.1.0-alpha.2](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.2)
是已独立核验的公开实验版，不是稳定版。通用 SDK、CLI 和 MCP 的合成数据示例详见[安装包指南](mcp-stdio.md)。
如需 Codex/OpenCode 插件，请使用独立安装包及[宿主安装指南](private-hosts.md)。

<a name="architecture-and-design-principles--架构与设计原则"></a>
<a name="roadmap--当前范围与后续"></a>

## 了解更多

[DSH 安装和恢复](../integrations/dsh/README.md) · [DSH 验证范围和平台评估](dsh-1.0-review.zh-CN.md)

[当前能力与路线图](project-status.md) ·
[记录与同步协议](records-and-sync.md) ·
[安全与使用边界](security.md) ·
[开放 Issues](https://github.com/hpoenixf/fundlix-pass/issues)

<a name="contribution-checks--开发验证"></a>

## 参与贡献

[选一个新人 Issue，开始验证你的第一个改动](../CONTRIBUTING.md)。

[MIT 许可证](../LICENSE)
