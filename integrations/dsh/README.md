# Fundlix Pass × DeepSeek Harness

## 私人记忆 · Linux 本地版 1.0.0

可以只用终端加密管理自己的文字，默认不发给模型。开启 DSH 时，只分享在终端核对并批准的那一条。旧的 `fundlix-dsh-note` 仍是明文便签，旧的 MCP 仅供虚构数据使用，二者均不会自动迁移。

**适用范围**：可信单用户 Linux、本地文件系统、Node.js 24.24.0、systemd-ask-password、util-linux 的 flock。分享给 DSH Web 0.4.0-rc.2 还需要 keyutils 及允许使用 Linux 会话密钥环的环境。在 Debian 系桌面可安装 `keyutils`。只在可信终端运行，确认 PATH 中使用系统安装的 keyctl，不要使用共享机器、不受信任的插件或远程暴露的 DSH。没有独立安全审计，请先用可重新创建的低敏记忆，确认备份恢复后再逐步使用。不要存账户口令、密钥、受监管材料或他人隐私。

1.0 支持本机私人库 CLI 和指定版本的 DSH Web 分享流程。DSH 宿主仍为候选版。明文偏好与虚构演示独立使用，演示依赖的 @fundlix/pass 仍为 alpha。无需把私人记录导入演示库。此版本不提供云同步、多人隔离或自动记忆提取。

### 单独使用加密库

在空目录执行以下命令，无需模型账号。已安装旧版时，先看下方升级步骤，跳过 init。

```bash
archive="$PWD/$(npm pack @fundlix/dsh-pass@1.0.0 --silent --ignore-scripts)"
npm install --ignore-scripts --no-audit --no-fund "$archive"
export PATH="$PWD/node_modules/.bin:$PATH"
fundlix-dsh-memory doctor
fundlix-dsh-memory init
fundlix-dsh-memory add
fundlix-dsh-memory list
fundlix-dsh-memory search
```

`doctor` 不打开库，检查 Node.js、Linux、flock 和口令工具。可选的密钥环显示 unavailable 时仍能单独管理库。visible 仅代表可见，分享还需要实际读写授权。

每次读写在本机终端输入口令。使用密码管理器生成并另存独立长口令（至少 16 字节），不要在聊天、环境变量或命令参数里填写。正文、搜索词和口令输入不回显。每条单行最多 8192 字节，最多 128 条。终端输入还可能受系统限制。`list` 和 `search` 在终端显示 ID 与前 32 个字符，注意屏幕、录屏及滚动历史。将下文的 ID 换成列表中的 32 位标识。

| 命令（前面加 fundlix-dsh-memory） | 效果 |
| --- | --- |
| `show ID` | 仅在本机终端显示全文 |
| `replace ID` | 覆盖这一条，重新输入正文 |
| `remove ID` | 输入 REMOVE 后从当前库删除，不清除旧备份 |
| `rotate` | 更换库口令并重新加密所有记录 |
| `backup /path/to/new.backup` | 另设不同的备份口令，拒绝覆盖，写入后比对 |
| `verify-backup /path/to/new.backup` | 用备份口令验证可读性和完整性，仅显示记录数，不与当前库比较，也不写入库 |
| `restore /path/to/new.backup` | 在没有现存库的账号下用备份口令解密，另设库口令并重建 |

备份文件须放在支持硬链接和目录同步的可信本地文件系统。程序先写完密文并同步，再创建目标文件名。若中断时恰好留下两个硬链接，恢复会拒绝多链接文件。请保留原库和原备份，把目标文件复制到新的私有目录成为独立文件，设置权限 0600，在空库环境执行 restore 核验。确认记录完整后再清理临时文件。进程中断测试不代表断电测试。

首次添加后立即备份到自己控制的独立介质，单独保管备份口令。使用另一干净本机账号测试恢复，备份须由该账号持有且权限 0600。恢复不合并现存库。切勿为测试删除原库。旧口令仍可能解开旧备份，遗失两套口令且无其他副本无法找回。

### 从 0.1.0-alpha.6 升级

1. 在原授权终端运行 `fundlix-dsh-memory lock`，停止 DSH。用旧版 `backup` 另存新备份，保留原始文件与旧口令。
2. 在同一系统用户的新安装目录按上方命令安装 1.0。运行 `doctor` 和 `fundlix-dsh-memory verify-backup /path/to/new.backup`。再用 `list`、`show ID` 核对原库。沿用 fundlix-private-v1 格式，读取不会改写文件。无需重新 init。
3. 需要演练恢复时使用独立空环境，恢复口令须与备份口令不同。验证成功后再开始编辑。原有明文便签不会自动加密，旧的分享授权需要重新申请。

### 按会话分享给 DSH

在上面的空目录继续。用一个独立内核会话同时启动 DSH 和授权终端。不要把 npm 登录环境、口令或正文交给宿主。

```bash
npm install --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2
export DSH_HOME="$PWD/.dsh-pass-profile"
dsh plugin --profile web add "$archive"
keyctl session - bash --noprofile --norc
unset FUNDLIX_PASS_NOTE FUNDLIX_PASS_DSH
FUNDLIX_PASS_PRIVATE=1 dsh web --no-open --port 0 &
host_pid=$!
```

1. 打开本地网址，在目标会话输入 `/pass request`，获取 3 分钟有效的请求码。没有正文进入预览。
2. 在启动 DSH 的同一 shell 运行 `fundlix-dsh-memory share ID CODE`，替换 ID 和请求码。检查终端原文和完整请求码，确认允许发送给当前模型后输入 SHARE。授权时限从终端确认开始计 5 分钟。
3. 回到原会话输入 `/pass select`。随后提问，当前会话会在组装用户上下文时附上这条文字。用 `/pass status` 检查。没有全库工具、自动提取或后台写入。关闭可选上下文时不会附带。
4. `/pass clear` 停止当前会话注入。终端 `fundlix-dsh-memory revoke CODE` 撤销单个请求或授权，`fundlix-dsh-memory lock` 清空这个 Linux 密钥环中本插件的全部授权。其他独立密钥环需分别清理。停止宿主时在同一 shell 执行 `kill "$host_pid"`，再 `exit`。

**分享意味着披露。** 提交给模型的原文可能进入供应商、工具和 DSH 的持久记录及后续消息。撤销只影响未来的上下文组装，无法收回历史内容、缓存、已组装请求及其衍生副本。日常管理私人记忆不必开启 DSH。不要把需要保密的文字授权给外部模型。

### 保护范围和恢复边界

- 库在 `~/.fundlix-private/vault`，目录 0700，文件 0600。口令经 scrypt（N=131072，r=8，p=1，随机 16 字节盐）生成索引密钥。索引与每条正文分别使用 AES-256-GCM，随机 12 字节 nonce、16 字节标签。记录使用独立随机密钥。索引验证密文清单。口令和索引密钥不写入系统密钥环。仅共享记录的临时解密密钥进入 Linux 内核会话密钥环，正常路径由内核超时回收，无明文文件回退。
- 每次变更全量重加密，旧授权在下次读取时失效。flock 协调本工具写入者，临时密文同步后原子改名。异常中断后先用 list 确认结果。不能检测整库连同历史版本一起回滚，不能保证物理擦除。备份不等于同步。标识、条数、时间和大致长度可能可见。
- 保护目标是静态文件泄露和避免误分享。不能隔离同一内核会话中已获权限的其他进程、管理员、恶意宿主、调试器或键盘记录程序。JS 内存、交换区和崩溃转储不能保证擦除。不要让不可信进程进入授权 shell。系统服务不可用时不开启分享，不会切换为明文。
- 卸载插件不会删除库。明文便签和演示库仍为独立模式。不要把私人文字写进下面的便签或演示示例。

## 独立明文模式：仅供可公开的工作偏好

适用 Linux、Node.js 24.24.0、DSH Web 0.4.0-rc.2。在可信的单用户本机使用。
本地便签以**明文**保存在 `~/.fundlix-dsh-notes/`。只写你愿意公开并发送给模型的文字，例如语言、技术栈、回答格式或公开项目约定。
不要放私人对话、公司内部信息、账号、密钥、账单、保单或身份资料。程序不检测敏感信息。
本地偏好独立于合成数据保险库，不会经过演示密钥、MCP、自动同步或后台提取。

在空目录执行。以下示例使用独立 DSH 配置，复用时保持同一工作目录。

```bash
archive="$PWD/$(npm pack @fundlix/dsh-pass@1.0.0 --silent --ignore-scripts)"
npm install --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2 "$archive"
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

请使用空目录和经过验证的 DSH 版本。安装包包含演示命令，不依赖仓库。请在单独的临时终端执行。

```bash
archive="$PWD/$(npm pack @fundlix/dsh-pass@1.0.0 --silent --ignore-scripts)"
npm install --ignore-scripts --no-audit --no-fund "$archive"
npm install --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2
export PATH="$PWD/node_modules/.bin:$PATH"
demo=$(./node_modules/.bin/fundlix-dsh-demo)
export DSH_HOME="$demo/home"
dsh plugin --profile web add "$archive"
FUNDLIX_PASS_DSH="$(cat "$demo/selection.json")" dsh web --no-open --port 0
```

在 Web 会话里依次运行 `/pass preview`、`/pass select` 和 `/pass clear`。应只看到纸鸢。换会话、清除或重新启动后必须重新预览。停止服务后运行 `dsh plugin --profile web remove @fundlix/dsh-pass`，退出临时终端。每次更换候选版本使用新目录和新配置，避免复用旧授权。

## 从源码验证两个入口

在 Linux、Node.js 24.24.0 和 Bash 下从仓库根目录开始。单独安装宿主，保持 Pass 核心零第三方运行时依赖。安装 npm 包和 DSH 插件需要网络。测试还需 Python 3、pexpect、keyutils、systemd-ask-password 和 flock，无需模型账号或 API key。仅在新建的隔离密钥环中运行，测试包含清空授权。备份目标需支持硬链接与目录同步。若写备份时进程意外退出，先核对备份，勿删除原库。

```bash
cd integrations/dsh
npm install --ignore-scripts --package-lock=false --no-audit --no-fund
host=$(mktemp -d)
npm install --prefix "$host" --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-rc.2
export PATH="$host/node_modules/.bin:$PATH"
keyctl session - env PASS_ISOLATED_KEYRING=1 npm test
keyctl session - bash verify.sh
```

看到 `PASS_DSH_SMOKE_OK (including bundle removal)` 即通过。脚本会创建临时 DSH_HOME，安装本地 tarball，启动回环地址的 Web 宿主，调用发现的 MCP 工具并尝试越权传参，在两个新会话里执行命令、检查上下文，再以独立 HOME 重启宿主验证本地偏好、替换失效和隔离，然后在独立测试终端执行加密库管理、备份恢复、DSH 授权和撤销，最后卸载并检查配置。不会调用模型，也不覆盖个人配置。若超时，可按下文手动启动 P1，附加 `--patch "$demo/mcp.yml"` 检查 MCP 启动日志。不要分享包含登录链接的宿主日志。只有测试同时启用两个入口。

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
