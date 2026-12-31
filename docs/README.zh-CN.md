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

**要在 DeepSeek Harness 里用记忆？** 参阅[独立 DSH 插件安装教程](../integrations/dsh/README.md)。
Linux 上可单独加密管理文字。分享一条记忆给 DSH Web 0.4.0-rc.2，须在终端授权并在会话中选择。
仅建议试用低敏内容。撤销只影响后续上下文，历史副本可能保留。插件尚无独立安全审计。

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
npm install --save-exact --ignore-scripts --no-audit --no-fund @fundlix/pass@0.1.0-alpha.1
./node_modules/.bin/fundlix-pass --help
```

[0.1.0-alpha.1](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.1)
是已独立核验的公开实验版，不是稳定版。当前源码可能有更新的实验能力；
详见[安装包合成示例](mcp-stdio.md)。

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
