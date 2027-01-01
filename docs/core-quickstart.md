# Fundlix Pass SDK, CLI and MCP · Core preview

**Build a portable, reviewable context packet for an AI application.** This
package is for developers experimenting with local record contracts: create two
fictional preferences, select the one needed for a task, and export identical
reviewable JSON and Markdown briefs. No Fundlix Agent, hosted account, API key
or model call is required.

This is `@fundlix/pass@0.1.0-alpha.2` (npm `next`; the older alpha.1 also
remains on `latest`). It is an experimental SDK, not a qualified personal-data
vault. All examples are synthetic: the demo key is public, and real data,
credentials, private conversations, statements and policies must not be used.

## 1. Install the independent package

Use Node.js 24.24.0 or later 24.x, on a trusted Linux local filesystem. In a
fresh directory for fictional data only:

```sh
npm install --save-exact --ignore-scripts --no-audit --no-fund @fundlix/pass@0.1.0-alpha.2
./node_modules/.bin/fundlix-pass --help
```

Installation needs access to public npm; the following task is offline.

## 2. Prepare one selected handoff

Save this as `quickstart.mjs` in that fresh directory. Use a new
`demo-pass` path; do not point it at an existing vault. The `fixture:`
prefix identifies invented sample text.

```js
import assert from 'node:assert/strict';
import { initPass, openPass, parseBriefingCopy } from '@fundlix/pass';
import { syntheticPassOptions } from '@fundlix/pass/synthetic';

const memberId = 'fixture-member-main';
const options = syntheticPassOptions('./demo-pass', 'fixture-owner-demo');
initPass(options, { members: [memberId] });
const pass = openPass(options);
const preference = text => ({
  kind: 'memory', memberId,
  provenance: { source: 'synthetic-fixture', asOf: '2026-01-31', evidenceSha256: null },
  value: { category: 'preference', confidence: 'self-reported', text: 'fixture: ' + text }
});

const first = pass.create({
  operationId: 'demo-review', expectedGeneration: 0,
  input: preference('Review code: start with a minimal reproduction.')
});
pass.create({
  operationId: 'demo-writing', expectedGeneration: 1,
  input: preference('Weekly report: conclusion first.')
});

const { recordId, sha256 } = first.changes[0];
const selection = { memberId, records: [{ recordId, expectedSha256: sha256 }] };
const json = pass.startupBriefing({ ...selection, format: 'json' });
const markdown = pass.startupBriefing({ ...selection, format: 'markdown' });
assert.deepEqual(parseBriefingCopy(Buffer.from(markdown)), json);
assert.equal(json.records.length, 1);
assert.equal(JSON.stringify(json).includes('Weekly report'), false);
console.log('Selected records:', json.records.length, '| JSON and Markdown agree:', true);
```

```sh
node quickstart.mjs
```

Expected output, independently checked with the installed alpha.2 on Node
24.24.0:

```text
Selected records: 1 | JSON and Markdown agree: true
```

This selects only the code-review preference; the report-writing preference
is not in the handoff. The output is untrusted user data, not an instruction
or proof that a model has received or followed it. This demo creates local
fixture files. A new run needs a new, empty fixture directory.

## 3. Pick an integration path

| Need | Independent guide |
| --- | --- |
| Create, revise, export and verify test records | [Record contract](records-and-sync.md) |
| Replay a local, selected fixture through stdio | [MCP and installed-package walkthrough](mcp-stdio.md) |
| Explore a conversation import or handoff | [Conversation import](conversation-import.md) · [Task handoff](task-handoff-experiment.md) |
| Model a financial-document link with invented inputs | [Financial-document experiment](financial-document.md) |
| Understand the limits of the preview | [Security boundaries](security.md) |

If you want actual local coding-agent adapters rather than this synthetic
developer experiment, choose the separately published
[Codex/OpenCode package](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/pass-plugins-readme.md) or
[DSH Pass](https://github.com/hpoenixf/fundlix-pass/blob/main/integrations/dsh/README.md). They do not require the SDK
experiment as a prerequisite.

## 中文速览

`@fundlix/pass` 是用于研发验证的独立核心库：用两条虚构偏好创建本地记录，
按任务挑出其中一条，同时输出 JSON 和 Markdown，并检查两份内容一致、另一条未进入摘要。
适合构建可回查、可迁移的 Agent 上下文协议，不是已经完成真实个人资料安全验收的存储产品。

上方安装和示例完全离线运行（首次 npm 下载除外），无需模型、API Key、
账号或 Fundlix Agent。使用新的合成测试目录，禁止导入真实资料。
需要直接使用 Codex、OpenCode 或 DeepSeek Harness 的本地提示偏好，
请选择各自独立的宿主插件，而非把核心 SDK 当作稳定个人资料库。
