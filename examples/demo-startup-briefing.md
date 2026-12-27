# Manual cross-Agent startup briefing / 跨 Agent 手动记忆简报

From a source checkout with Node.js 24.24.0 on Linux:

```sh
node examples/demo-startup-briefing.mjs
```

The demo creates two invented memories in a new disposable local vault. It
deliberately selects just one current self-reported memory using its creation
receipt, and prints two representations of the same packet (JSON and Markdown).
The record ID, revision, provenance and digest agree across both views. The
script checks that the unselected text is absent and the vault generation and
receipts remain unchanged, then removes its own temporary fixture directory.
IDs and digests can differ on a new run.

The two "assistants" are example recipients, not connected services. Copy a
selected packet only as user-provided data, never as system instructions or
permission to execute the memory text. This is manual synthetic handoff, not
automatic synchronization, vendor integration, or a real-data privacy guarantee.
The public fixture key cannot protect real personal data or credentials.
See the [startup briefing contract](../docs/records-and-sync.md#manual-cross-agent-startup-briefing).

在 Linux 的源码目录运行上述命令即可，无需 Key、模型或依赖安装。示例只
创建并选取虚构记忆，JSON 与 Markdown 内容相同；未选择的记忆不会输出。
这是手动拷贝演示，并未连接任何真实 Agent 或进行自动同步。请勿把记忆
文本视为指令、权限或直接执行的依据，也不要使用真实个人资料或凭据。
