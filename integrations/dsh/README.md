# Fundlix Pass × DeepSeek Harness

仅用于虚构数据的本地只读实验。仅适用于 Linux、Node.js 24.24.0 与 DSH Web 0.4.0-rc.2。请从
[源码目录](https://github.com/hpoenixf/fundlix-pass/tree/main/integrations/dsh)
运行下列命令。不要使用真实记忆、对话、账单、凭证或个人资料。演示密钥可公开推导。

## 从首发候选包体验

在空目录中放入经过核验的本地压缩包，使用与下文相同版本的 dsh。安装包包含演示命令，不依赖仓库。请在单独的临时终端执行。

```bash
archive="$PWD/fundlix-dsh-pass-0.1.0-alpha.1.tgz"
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

看到 `PASS_DSH_SMOKE_OK (including bundle removal)` 即通过。脚本会创建临时 DSH_HOME，安装本地 tarball，启动回环地址的 Web 宿主，调用发现的 MCP 工具并尝试越权传参，在两个新会话里执行命令、检查上下文，停机卸载并检查配置。不会调用模型，也不覆盖个人配置。若超时，可按下文手动启动 P1，附加 `--patch "$demo/mcp.yml"` 检查 MCP 启动日志。不要分享包含登录链接的宿主日志。只有测试同时启用两个入口。

## 手动试用

在上一步的源码终端创建一次性资料库。示例使用已发布的 @fundlix/pass@0.1.0-alpha.1，写入纸鸢和云朵两条虚构记忆，只选择纸鸢。以下两个入口任选一个。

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
