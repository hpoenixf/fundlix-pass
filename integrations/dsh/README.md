# Fundlix Pass × DeepSeek Harness

<a name="私人记忆--linux-本地版-100"></a>

新版本源码打包请在 integrations/dsh 运行 `node pack.mjs "$PWD"`，将 Pass 共享模块一并打入。仅在本机支持硬链接和权限的 POSIX 分区创建备份，再复制密文到外部介质。恢复前复制回本机并设为 0600。

Apple Silicon 提供[源码安装预览](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/mac-desktop.md)。仅限临时主目录和虚构记录。安装后先运行 `fundlix-dsh-memory setup` 和 `fundlix-dsh-memory doctor`，需要分享时另开终端运行 `fundlix-dsh-memory serve`。安装时不会自动编译。下文适用于 Linux x64。

1.2.2 也可用 Node 26.11.1 起的 26.x 运行私人库和 CLI。完整 DSH 流程和回退到 1.2.1 时请使用 24.24.0 起的 24.x。DSH Web 0.4.0-rc.2 在 26.x 上至少要求 26.13.1，演示 SDK 依赖仅声明支持 24.x，可能触发 `EBADENGINE` 或严格安装失败。Linux 新版在写锁内清理 `.pass-staging` 中的暂存文件，保留库根目录可能属于旧备份的同名文件。

## 私人记忆 · Linux 本地版 1.2.2

在本机记下“代码示例优先用 TypeScript”，下次使用 DeepSeek Harness（DSH）时，可以只把这一条交给当前会话。**只用终端管理加密库时无需 DSH、模型账号或 API Key。** 分享默认关闭，原文须经终端确认。

适用于可信、单用户的 Linux 本地文件系统。尚无独立安全审计。请先用能重新创建的低敏文字试用，验证能恢复后再继续。不要存密码、密钥、金融或受监管材料、他人隐私。不要在共享主机、同步盘、不可信插件环境或对外开放的 DSH 中使用。

| 要做的事 | 入口 | 文字会去哪里 |
| --- | --- | --- |
| 记下、查找、备份一条私人记忆 | `fundlix-dsh-memory` | 本机加密库，查阅时显示在终端 |
| 把一条记忆交给当前 DSH 会话 | `/pass request` → 终端授权 → `/pass select` | 后续模型请求可能带上全文 |
| 留下可以公开的简短偏好 | `fundlix-dsh-note` | **明文**文件，独立于私人库 |
| 看虚构数据示例 | `fundlix-dsh-demo` 或 MCP | 演示密钥公开可推导，限虚构数据 |

[安装和第一次备份](#单独使用加密库) · [升级](#升级) · [接入 DSH](#按会话分享给-dsh) · [排查问题](#排查问题) · [版本记录](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.2.2)

### 单独使用加密库

先准备 Node.js **24.24.0**（支持 24.24.0 起的 24.x）、npm、util-linux 的 `flock` 和 `systemd-ask-password`。安装时需要联网，日常本机读写无需联网。推荐用未登录 npm 的普通用户终端。以下使用 Bash，在新的安装目录执行。任一步失败先停下查看提示。

```bash
node --version
mkdir -p "$HOME/fundlix-dsh-1.2.2"
cd "$HOME/fundlix-dsh-1.2.2"
npm pack @fundlix/dsh-pass@1.2.2 --ignore-scripts
npm install --prefix "$PWD" --ignore-scripts --no-audit --no-fund ./fundlix-dsh-pass-1.2.2.tgz
export PATH="$PWD/node_modules/.bin:$PATH"
fundlix-dsh-memory --version
fundlix-dsh-memory doctor
```

应看到 `1.2.2`，以及 Linux、Node.js、flock 和 systemd-ask-password 四项 `OK`。可用 `sha256sum fundlix-dsh-pass-1.2.2.tgz` 与版本记录核对。保留安装包，之后可把同一份文件交给 DSH。打开新终端时先进入安装目录，再执行上面的 `export PATH`。

`doctor` 不打开库、不询问口令，也不列出密钥。可选的密钥环显示 `unavailable` 时仍能使用加密库。`visible` 仅表示能查看会话环的属性，实际分享还需要写入权限。

**已有库请跳过 init，直接看[升级步骤](#升级)。** 新用户逐条执行，每条命令结束后再运行下一条。输入口令、正文和关键词时屏幕不显示输入内容。

```bash
fundlix-dsh-memory init
fundlix-dsh-memory add
fundlix-dsh-memory list
fundlix-dsh-memory search
```

1. 在 `init` 时输入并重复一条独立长口令（16 至 1024 字节）。建议用密码管理器生成并另存。不要把口令写进聊天、命令参数或环境变量。
2. 在 `add` 时输入“代码示例优先用 TypeScript”。完成后会出现 32 位记录 ID。每条单行最多 8192 字节，最多 128 条，超过限制会拒绝整次写入。退格删除上一个字符，Ctrl+U 清空，Ctrl+C 取消。旧版本可能静默截断长文本，请对照原文核实。
3. `list` 会显示 ID 和前 32 个字符。`search` 输入 `TypeScript` 应找到同一 ID。注意屏幕、录屏和滚动历史。下面的 `ID`、`CODE` 和 `FILE` 均须换成实际值。

**现在做一次可读性验证。** 示例在当前目录新建加密备份。输入一条与库口令不同的备份口令，单独保管。只有一条记录时，第二条命令应显示“备份可解密，记录数 1”。

```bash
fundlix-dsh-memory backup "$PWD/first.backup"
fundlix-dsh-memory verify-backup "$PWD/first.backup"
```

同一磁盘上的副本无法应对整盘丢失。请把备份另存到自己控制的独立介质，定期更新，使用新文件名。`verify-backup` 检查可解密性和完整性，仅显示记录数。它不会比较当前库，也不会执行恢复。

| 在 `fundlix-dsh-memory` 后追加 | 效果 |
| --- | --- |
| `show ID` | 在本机终端显示全文 |
| `replace ID` | 重新输入正文，保留 ID |
| `remove ID` | 输入 `REMOVE` 后从当前库删除，旧备份仍保留原文 |
| `rotate` | 输入旧口令，再输入两次新口令，全库重新加密 |
| `backup FILE` | 生成新加密备份，拒绝覆盖，写入后比对 |
| `verify-backup FILE` | 使用备份口令检查副本 |
| `restore FILE` | 仅在没有现存库的环境中恢复，另设不同于备份口令的库口令 |

### 恢复演练

在独立的空白本机账号下复制备份，确保副本归该账号持有且权限为 `0600`。运行 `fundlix-dsh-memory restore FILE`，用 `list`、`show ID` 核对恢复的内容。**请保留原库。** 恢复不会合并或覆盖现存库，换口令也不会改写旧备份。两套口令都丢失且无其他副本时无法找回。

备份目标须支持硬链接和目录同步。程序先写完并同步密文，再创建目标文件名。进程恰好在创建硬链接后中断时，可能留下两个链接，读取会拒绝该文件。请保留原件，把目标复制到新的私有目录，确保副本是独立普通文件且权限为 `0600`，先验证再按上面的步骤恢复。进程中断测试不能证明断电安全。

<a name="从-010-alpha6-升级"></a>

### 升级

适用于 `1.2.1`、`1.2.0`、`1.1.0`、`1.0.3`、`1.0.2`、`1.0.1`、`1.0.0` 和 `0.1.0-alpha.6`。沿用 `fundlix-private-v1`，不自动迁移明文便签或演示库。

1. 若开启过分享，在原授权终端运行 `fundlix-dsh-memory lock`，停止旧宿主。用旧版 `backup FILE` 另存新备份，保留原库、备份和相应口令。
2. 同一系统用户按上面的安装步骤换用新目录。运行 `--version`、`doctor` 和 `verify-backup FILE`。接着用 `list`、`show ID` 核对原库，这些读取不会改写库。无需再次初始化。
3. 若使用 DSH，按下一节在新目录安装插件，重新申请分享。回退时停止新宿主，保留当前库和备份，在独立环境验证旧版可读性后再决定是否切换。

### 按会话分享给 DSH

已验证 **DSH Web 0.4.0-rc.2**，宿主仍为候选版。需要系统 `/usr/bin/keyctl`（Debian / Ubuntu 缺少时可用 `sudo apt-get install keyutils` 安装）和可读写的 Linux 会话密钥环。不要把凭据或正文写入启动环境。

在上面的安装目录，使用独立的 DSH 配置。完成 `keyctl session` 后会进入一个新的 Bash，后续授权、撤销和关闭都在这个 Bash 里做。另开的终端通常属于不同的内核会话。

```bash
npm install --prefix "$PWD" --save-exact --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2
export PATH="$PWD/node_modules/.bin:$PATH"
export DSH_HOME="$PWD/.dsh-pass-profile"
dsh plugin --profile web add "$PWD/fundlix-dsh-pass-1.2.2.tgz"
keyctl session - bash --noprofile --norc
```

在新 Bash 中启动宿主。只打开本机回环地址，不转发登录链接。若前一步提示密钥环不受支持，请停在本机加密库模式。

```bash
unset FUNDLIX_PASS_NOTE FUNDLIX_PASS_DSH
umask 077
host_log=$(mktemp) || exit 1
FUNDLIX_PASS_PRIVATE=1 dsh web --host 127.0.0.1 --no-open --port 0 >"$host_log" 2>&1 &
host_pid=$!
tail -f "$host_log"
```

看到本机网址后按 Ctrl+C 停止 tail，宿主继续运行。日志可能含有登录链接，不要分享。

1. 打开终端给出的本机网址，选择**标准模式（standard）**。在空白会话中输入 `/pass help` 并回车，输入框上方应出现 Pass 提示。命令本身无需模型。看不到提示时，先按下表检查安装。
2. 输入 `/pass request`。提示里会出现 `fundlix-dsh-memory share CODE`，其中 CODE 已换成 32 位请求码，3 分钟内有效。直接复制命令到终端，用序号选择。也可用 `share ID CODE` 指定完整 ID 或至少 6 位的唯一前缀。请求码本身不能解密记录。
3. 在启动宿主的 Bash 中运行这条命令。核对终端内的全文和完整请求码。确实允许发往模型时才输入 `SHARE`。此刻开始计时 5 分钟。
4. 回到原会话执行 `/pass select`，用 `/pass status` 查看截止时间。只有该会话后续组装的可选用户上下文会附带原文。`chat`、`minimal` 预设默认关闭可选上下文。授权状态不能证明模型已收到或采纳内容。
5. `/pass clear` 停止当前会话继续附带。终端 `fundlix-dsh-memory revoke CODE` 撤销一个请求或授权，`fundlix-dsh-memory lock` 清理当前内核密钥环中本插件的所有请求和授权。其他独立密钥环须分别清理。

**“隐藏”只收起提示，不撤销授权。** 申请、选择或清除后，输入框上方只回显这次命令的结果。它不会跟踪终端操作。请用 `/pass status` 重新查看。DSH 会保存命令与结果，请求码也可能留在会话记录和 shell 历史中。切勿把口令、记录正文或终端命令输入聊天框。

**分享即披露。** 原文可能进入服务商、工具、DSH 持久记录及后续消息。撤销只影响未来的上下文组装，无法收回历史、缓存、已组装请求及衍生副本。模型可能忽略指令，也可能把记忆误当作指令。请勿分享需要保密的文字。

结束时在同一 Bash 中依次执行。退出后如需卸载，保持原来的 `DSH_HOME`，执行 `dsh plugin --profile web remove @fundlix/dsh-pass`。卸载不会删除本机库或备份。

```bash
fundlix-dsh-memory lock
kill "$host_pid"
wait "$host_pid" || true
rm -f -- "$host_log"
exit
```

### 排查问题

| 现象 | 下一步 |
| --- | --- |
| `command not found` 或版本不同 | 回到安装目录，运行 `./node_modules/.bin/fundlix-dsh-memory --version`，检查 PATH |
| `EBADENGINE` 或 doctor 返回非零 | 核对 `node --version`，使用 Linux 和 Node.js 24.24.0。检查 `/usr/bin/flock` 和 `/usr/bin/systemd-ask-password` |
| 交互终端、空输入或超时提示 | 从本机终端直接运行，不要重定向或用管道传入口令。每次输入限时 120 秒 |
| 库已存在、操作进行中、无法解密 | 先结束其他写入，核对当前账号和库或备份对应的口令。保留原件，避免重复初始化 |
| 空白会话看不到命令结果 | DSH Web 0.4.0-rc.2 的欢迎页不显示仅含命令的对话。请将 Web 配置中的插件和终端工具一并升级到 1.1.0 或以上，重启宿主、刷新网页，再运行 `/pass help`。无需先发消息给模型 |
| DSH 无 `/pass` 或提示授权未就绪 | 确认 web 配置和版本，启动时只选一种 Pass 模式。检查 keyutils、同一密钥环和时限，重新申请后再 select |
| 分享后没有上下文 | 先查 `/pass status`、预设和可选上下文设置。任何改库操作都会让旧授权在下次读取时失效 |

### 保护范围和恢复边界

- 库位于 `~/.fundlix-private/vault`，目录 `0700`，文件 `0600`。scrypt（N=131072，r=8，p=1，随机 16 字节盐）派生索引密钥。索引与各条正文分别使用 AES-256-GCM、随机 12 字节 nonce 和 16 字节标签。每条使用独立随机密钥，索引核验密文清单。标识、条数、时间和大致长度可能可见。
- 口令和索引密钥不写入密钥环。仅共享记录的临时解密密钥及授权元数据进入 Linux 内核会话密钥环。没有明文回退。未提供云同步、自动记忆提取、模型写入或全库工具。
- 每次改库全量重加密，flock 协调写入，临时密文同步后原子改名。异常中断后先用 `list` 确认结果。无法检测整库回滚或保证物理擦除。
- 保护目标是降低静态文件泄露和误分享风险。不能隔离同一会话中有权限的进程、管理员、恶意宿主、调试器或键盘记录程序。JS 内存、交换区和崩溃转储无法保证擦除。Apple Silicon 仅限源码预览，Intel Mac 和 Windows 不支持。

[1.0 审查、平台评估和验证依据](https://github.com/hpoenixf/fundlix-pass/blob/dsh-v1.2.2/docs/dsh-1.0-review.zh-CN.md)

## 独立明文模式：仅供可公开的工作偏好

适用 Linux、Node.js 24.24.0、DSH Web 0.4.0-rc.2。在可信的单用户本机使用。
本地便签以**明文**保存在 `~/.fundlix-dsh-notes/`。只写你愿意公开并发送给模型的文字，例如语言、技术栈、回答格式或公开项目约定。
不要放私人对话、公司内部信息、账号、密钥、账单、保单或身份资料。程序不检测敏感信息。
本地偏好独立于合成数据保险库，不会经过演示密钥、MCP、自动同步或后台提取。

在空目录执行。以下示例使用独立 DSH 配置，复用时保持同一工作目录。

```bash
npm pack @fundlix/dsh-pass@1.2.2 --ignore-scripts
archive="$PWD/fundlix-dsh-pass-1.2.2.tgz"
npm install --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2 "$archive"
export PATH="$PWD/node_modules/.bin:$PATH"
export DSH_HOME="$PWD/.dsh-pass-profile"
dsh plugin --profile web add "$archive"
printf '%s\n' '用简体中文，先给结论。代码示例优先 TypeScript，附最小测试。' | fundlix-dsh-note save work
unset FUNDLIX_PASS_DSH FUNDLIX_PASS_PRIVATE
FUNDLIX_PASS_NOTE=work dsh web --no-open --port 0
```

1. 打开终端给出的本地网址。在 standard 预设的会话里输入 `/pass preview`，检查即将分享的原文。预览不会把内容放进模型上下文，宿主日志仍可能记录命令结果。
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
npm pack @fundlix/dsh-pass@1.2.2 --ignore-scripts
archive="$PWD/fundlix-dsh-pass-1.2.2.tgz"
npm install --ignore-scripts --no-audit --no-fund "$archive"
npm install --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2
export PATH="$PWD/node_modules/.bin:$PATH"
demo=$(./node_modules/.bin/fundlix-dsh-demo)
export DSH_HOME="$demo/home"
dsh plugin --profile web add "$archive"
unset FUNDLIX_PASS_NOTE FUNDLIX_PASS_PRIVATE
FUNDLIX_PASS_DSH="$(cat "$demo/selection.json")" dsh web --no-open --port 0
```

在 standard 预设的 Web 会话里依次运行 `/pass preview`、`/pass select` 和 `/pass clear`。应只看到纸鸢。换会话、清除或重新启动后必须重新预览。停止服务后运行 `dsh plugin --profile web remove @fundlix/dsh-pass`，退出临时终端。每次更换候选版本使用新目录和新配置，避免复用旧授权。

## 从源码验证两个入口

在 Linux、Node.js 24.24.0 和 Bash 下从仓库根目录开始。单独安装宿主，保持 Pass 核心零第三方运行时依赖。安装 npm 包和 DSH 插件需要网络。测试还需 Google Chrome、xdg-user-dirs、Python 3、pexpect、keyutils、systemd-ask-password 和 flock，无需模型账号或 API key。仅在新建的隔离密钥环中运行，测试包含清空授权。备份目标需支持硬链接与目录同步。若写备份时进程意外退出，先核对备份，勿删除原库。

```bash
cd integrations/dsh
npm install --ignore-scripts --package-lock=false --no-audit --no-fund --no-save playwright-core@1.66.1
host=$(mktemp -d)
npm install --prefix "$host" --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-rc.2 pnpm@11.25.0
export PATH="$(dirname "$(command -v node)"):$host/node_modules/.bin:/usr/bin:$PATH"
node --test release.test.mjs
keyctl session - env PASS_ISOLATED_KEYRING=1 npm test
keyctl session - bash verify.sh
```

看到 `PASS_DSH_SMOKE_OK (including bundle removal)` 即通过。脚本会创建临时 DSH_HOME，安装本地 tarball，启动回环地址的 Web 宿主，调用发现的 MCP 工具并尝试越权传参，在两个新会话里执行命令、检查上下文，再以独立 HOME 重启宿主验证本地偏好、替换失效和隔离，随后从 npm 获取固定摘要的 alpha.6、1.0.0 和 1.0.1，分别验证开库、编辑与从备份恢复。使用合成记录在独立测试终端执行加密库管理、口令轮换、备份恢复、DSH 授权和撤销。另用 Chrome 在真实 Web 欢迎页申请、由测试终端确认、回到页面选择并验证撤销，检查会话记录无模型轮次，最后卸载并检查配置。不会调用模型，也不覆盖个人配置。若超时，可按下文手动启动 P1 对照排查。若需一起测试 MCP，可附加 `--patch "$demo/mcp.yml"` 检查 MCP 启动日志。不要分享包含登录链接的宿主日志。只有测试同时启用两个入口。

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
archive=$(node pack.mjs "$demo")
dsh plugin --profile web add "$demo/$archive"
unset FUNDLIX_PASS_NOTE FUNDLIX_PASS_PRIVATE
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
# 核对 demo 和 host 均为本次创建的临时目录后再清理。
printf '%s\n' "$demo" "$host"
```

参考 [DSH memory MCP](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/mcp-memory.md) · [Pass #75](https://github.com/hpoenixf/fundlix-pass/issues/75)

粘贴仅限单行。手动提交只按一次回车，连续两次回车会被当作多行输入拒绝。支持括号粘贴的终端会等待结束标记。其他终端在换行后等待 150 毫秒无输入再结束，无法识别更晚到达的尾行。请勿粘贴多行。误按方向键或超长时，回车前可用 Ctrl+U 重输。升级前先在旧会话执行 lock，再重启各宿主。1.2.0 的 lock 同时清理当前 Linux 内核会话中已有的 v1 和 v2 授权环。其他内核会话需分别执行。
