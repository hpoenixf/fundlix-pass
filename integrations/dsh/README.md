# Fundlix Pass × DeepSeek Harness

## 日常使用：带入一条自己的工作偏好

适用 Linux、Node.js 24.24.0、DSH Web 0.4.0-rc.2。在可信的单用户本机使用。
本地便签以**明文**保存在 `~/.fundlix-dsh-notes/`。只写你愿意公开并发送给模型的文字，例如语言、技术栈、回答格式或公开项目约定。
不要放私人对话、公司内部信息、账号、密钥、账单、保单或身份资料。程序不检测敏感信息。
本地偏好独立于合成数据保险库，不会经过演示密钥、MCP、自动同步或后台提取。

在空目录放入已验证的插件压缩包。以下示例使用独立 DSH 配置，复用时保持同一工作目录。

```bash
archive="$PWD/fundlix-dsh-pass-0.1.0-alpha.2.tgz"
npm install --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-rc.2 "$archive"
export PATH="$PWD/node_modules/.bin:$PATH"
export DSH_HOME="$PWD/.dsh-pass-profile"
dsh plugin --profile web add "$archive"
printf '%s\n' '用简体中文，先给结论。代码示例优先 TypeScript，附最小测试。' | fundlix-dsh-note save work
unset FUNDLIX_PASS_DSH
FUNDLIX_PASS_NOTE=work dsh web --no-open --port 0
```

1. 打开终端给出的本地网址。在会话里输入 `/pass preview`，检查即将分享的原文。预览不会把内容放进模型上下文，宿主日志仍可能记录命令结果。
2. 输入 `/pass select`，随后正常提问。只有当前会话后续组装的用户上下文会附带这条偏好，模型可能不采纳。宿主关闭可选运行时上下文时不会附带。用 `/pass status` 检查授权。
3. 输入 `/pass clear` 停止继续附带。预览起 30 分钟后、重新预览、原文变更、删除、读取失败或重启时都须重新选择。**既有消息、日志、已组装请求和服务商副本不会被清除**。若要避免旧消息继续影响回答，请另开新会话。

### 管理和迁移

每个别名对应一行非敏感文字，含换行输入最多 2048 字节，别名用小写字母开头，后续可带数字和短横线，最长 32 位。
在配置好上述 PATH 的同一系统账号下运行。也可直接执行 `fundlix-dsh-note save work` 输入一行，回车后按 Ctrl+D。

```bash
fundlix-dsh-note show work
printf '%s\n' '请优先给出最小可运行示例。' | fundlix-dsh-note replace work
fundlix-dsh-note show work | fundlix-dsh-note save writing
fundlix-dsh-note remove writing
```

`save` 拒绝覆盖。修改后重新预览和选择。通过 `show` 可以手动带到其他助手。换别名需重启并指定新的 `FUNDLIX_PASS_NOTE`。
退出后可用 `dsh plugin --profile web remove @fundlix/dsh-pass` 卸载，另用 `fundlix-dsh-note remove work` 删除本地文件。
卸载不会删除便签。同一系统账号下的其他程序、插件及有文件权限的工具仍可读取这些明文，不能依赖会话开关隔离它们。请保持可信本地主目录、单写入者，避免共享主机和同步盘。目录 0700、文件 0600，无加密、恢复或安全擦除承诺。

## 可选：虚构记忆演示（请用另一个终端）

在空目录中放入经过核验的本地压缩包，使用与下文相同版本的 dsh。安装包包含演示命令，不依赖仓库。请在单独的临时终端执行。

```bash
archive="$PWD/fundlix-dsh-pass-0.1.0-alpha.2.tgz"
npm install --ignore-scripts --no-audit --no-fund "$archive"
demo=$(./node_modules/.bin/fundlix-dsh-demo)
export DSH_HOME="$demo/home"
dsh plugin --profile web add "$archive"
FUNDLIX_PASS_DSH="$(cat "$demo/selection.json")" dsh web --no-open --port 0
```

在 Web 会话里依次运行 `/pass preview`、`/pass select` 和 `/pass clear`。应只看到纸鸢。换会话、清除或重新启动后必须重新预览。停止服务后运行 `dsh plugin --profile web remove @fundlix/dsh-pass`，退出临时终端。每次更换候选版本使用新目录和新配置，避免复用旧授权。

## 从源码验证两个入口

在 Linux、Node.js 24.24.0 和 Bash 下从仓库根目录开始。单独安装宿主，保持 Pass 核心零第三方运行时依赖。安装 npm 包和 DSH 插件需要网络。测试无需模型账号或 API key。

```bash
cd integrations/dsh
npm install --ignore-scripts --package-lock=false --no-audit --no-fund
host=$(mktemp -d)
npm install --prefix "$host" --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-rc.2
export PATH="$host/node_modules/.bin:$PATH"
npm test
bash verify.sh
```

看到 `PASS_DSH_SMOKE_OK (including bundle removal)` 即通过。脚本会创建临时 DSH_HOME，安装本地 tarball，启动回环地址的 Web 宿主，调用发现的 MCP 工具并尝试越权传参，在两个新会话里执行命令、检查上下文，再以独立 HOME 重启宿主验证本地偏好、替换失效和隔离，最后卸载并检查配置。不会调用模型，也不覆盖个人配置。若超时，可按下文手动启动 P1，附加 `--patch "$demo/mcp.yml"` 检查 MCP 启动日志。不要分享包含登录链接的宿主日志。只有测试同时启用两个入口。

## 手动试用

以下仅针对原有合成模式。不要导入真实资料。演示密钥可公开推导。在上一步的源码终端创建一次性资料库。示例使用已发布的 @fundlix/pass@0.1.0-alpha.1，写入纸鸢和云朵两条虚构记忆，只选择纸鸢。以下两个入口任选一个。

```bash
demo=$(node demo.mjs)
export DSH_HOME="$demo/home"
```

### P0 · MCP 实时读取

```bash
dsh web --patch "$demo/mcp.yml" --no-open --port 0
```

DSH 启动本地 stdio 子进程。配置固定 owner、member 和 record，工具
`mcp__pass__read_context` 只接受空对象。每次读取所选记录的**当前有效版本**，不能列举或写入。此授权在配置生效范围内共享，独立于原生插件的会话开关。退出宿主并移除该启动参数可停止后续读取。严禁把这条实时授权当成一次性快照。

### P1 · 原生插件和启动摘要

```bash
archive=$(npm pack --silent --pack-destination "$demo")
dsh plugin --profile web add "$demo/$archive"
FUNDLIX_PASS_DSH="$(cat "$demo/selection.json")" dsh web --no-open --port 0
```

在新会话第一条模型消息前按顺序操作。斜杠命令直接在宿主运行，命令记录可能保留在本地日志中。

| 命令 | 结果 |
| --- | --- |
| `/pass` 或 `/pass status` | 查看候选 ID、版本与选择状态，默认关闭 |
| `/pass preview` | 预览将要分享的数据，不触发模型调用 |
| `/pass select` | 须先在同一会话预览。允许后续上下文组装附带选定版本的摘要 |
| `/pass clear` | 停止该会话后续注入，保留资料库记录 |

启动配置仅接受本地操作者指定的一个候选。换记录需重新审核 ID 和摘要哈希，重启并重新选择。每次组装通过 Pass SDK 核验版本，变更、删除或读取失败时不返回旧内容。DSH 将摘要作为不可信用户上下文，禁用模板插值。关闭可选运行时上下文会抑制摘要。模型请求可能将内容发送到服务商，历史副本和已组装请求无法撤回。会话选择仅存在于内存，无法隔离同进程其他插件。未实现自动提取、同步、写回或任务恢复。

停止宿主后卸载。源码调试可跳过安装，用 `--patch "$demo/native.yml"` 直接加载入口，避免重复安装。

```bash
dsh plugin --profile web remove @fundlix/dsh-pass
unset DSH_HOME
rm -rf -- "${demo:?}" "${host:?}"
```

参考 [DSH memory MCP](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/mcp-memory.md) · [Pass #75](https://github.com/hpoenixf/fundlix-pass/issues/75)
