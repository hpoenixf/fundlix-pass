# DSH Pass 1.0 使用范围与平台评估

[安装、备份和恢复](../integrations/dsh/README.md) · [发布与恢复流程](../NPM-PUBLISHING.md) · [后续工作 #75](https://github.com/hpoenixf/fundlix-pass/issues/75)

**适合在可信的单用户 Linux 机器上，先试用可以重新创建的低敏文字。** 需要保护客户资料、账单、保单、账号凭据或多人共享数据时，请勿采用这条路径。评估范围是 `@fundlix/dsh-pass`，独立于 `@fundlix/pass` 的合成数据演示。本次是维护者的实现审查与自动化验收，未做独立安全审计、真实用户研究或外部模型验证。

## 如何判断 1.0.0 可以安装

- [发布提交 d228db6](https://github.com/hpoenixf/fundlix-pass/tree/d228db665ab4923557e30b5dcc379bea3f308238/integrations/dsh) 与 [dsh-v1.0.0](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.0.0) 对应。[原始发布 Run](https://github.com/hpoenixf/fundlix-pass/actions/runs/52954416009) 第一次执行就通过了 qualify、publish、consumer。consumer 等待约三分钟才取到公开包。
- 首次读回时，npm `latest` 是 `1.0.0`，`next` 是 `0.1.0-alpha.6`。从公共 registry 匿名下载、安装，按源码文件清单逐字节核对。使用 Node.js 24.24.0 和 npm 11.21.3 从标签重新打包，SHA-256 与下载件相同。`npm audit signatures` 核验了两个包的注册表签名和一份来源证明。
- [Linux 再验收](https://github.com/hpoenixf/fundlix-pass/actions/runs/52957696947/job/163962630904) 从 npm 重新下载同一制品。运行了 21 项插件测试、5 项发布判断测试，均通过，无跳过。另以虚构数据在伪终端驱动真实 CLI、Linux 内核会话密钥环、DSH Web 0.4.0-rc.2 的插件安装、会话命令、上下文组装和卸载。没有进行网页点击测试，也未发起模型对话。
- 1.0.0 的公开包 SHA-256 为 `f12faf510541d120dadd2324b5ae3f4ffba2edd1096e0f01e94a6b332dc21a09`。后续版本请用各自的 Release 核对，不要沿用这个摘要。

## 沿着一条记忆检查数据去向

| 环节 | 实现保证 | 使用时仍需注意 |
| --- | --- | --- |
| 终端输入 | 私人库命令要求交互终端。口令、正文、搜索词由系统口令工具读取，常规路径不回显。 | `list` 和 `search` 显示预览。`show` 和授权确认会显示原文。记录 ID、请求码和文件名可能进入 shell 历史。 |
| 本机静态文件 | [vault.mjs](../integrations/dsh/vault.mjs) 检查目录与文件权限。索引、记录分别认证加密，每次改库重新生成记录密钥。 | 数量、标识、大小与时间可能暴露。不能识别原样回滚的整个旧库。不能保证擦除内存、交换区、文件系统快照或旧备份。 |
| 持久写入 | 写入者使用文件锁，密文同步后原子替换。备份用独立口令和新文件，拒绝覆盖。测试覆盖进程中断、截断、口令错误与恢复。 | 依赖本地文件系统、硬链接和目录同步。未做断电或网络盘测试。验证记录数后仍需在独立空环境演练恢复。 |
| 明文便签和演示 | 三种启动模式互斥。明文便签、合成示例和私人库使用不同目录及读取路径。 | 旧便签不会自动加密。MCP 的虚构记录授权独立于会话开关。插件不会自动识别用户误填的敏感文本。 |
| 授权 | [private-session.mjs](../integrations/dsh/private-session.mjs) 为会话保存请求码与启用状态。3 分钟内在终端核对，确认后只交出一条记录的临时密钥，限时 5 分钟。还须在原会话 select。 | 会话密钥环为进程树共享。拥有访问权限的进程和被信任的宿主都在边界内。不能隔离同权限恶意进程。 |
| 模型上下文 | 再次读取会校验库快照。只有目标会话能经插件取得选中记录，内容以用户数据附带，禁用模板插值。 | 可选上下文受宿主预设控制。数据标注不能防止模型误解指令。原文可能被供应商、工具和宿主历史保留。 |
| 撤销 | clear 停止会话附带。revoke 针对请求码，lock 仅清理当前 Linux 会话环中的插件子环。改库也会让旧快照失效。 | 已捕获的上下文和任何副本都可能保留。独立内核会话需分别处理。不要把锁定或卸载理解为清除历史。 |

## 为什么需要 1.0.1

- 1.0.0 的帮助选项、缺少交互终端、库冲突和解密失败指向同一句提示。重复初始化和向现存库恢复还会先要求输入新口令。1.0.1 提前检查冲突，给出下一步，只输出固定诊断。错误口令与损坏文件仍统一提示无法解密。
- 旧版通过 PATH 查找 keyctl。查找子环失败时，lock 可能尝试创建空环。新版本固定使用系统 `/usr/bin/keyctl`，查询失败时不把新建空环当作已清理。doctor 只探测会话环属性，单独使用加密库无需密钥环。
- 原联调省略了 DSH 的 Agent 作用域，并在终端撤销后又执行了全局清理。新[宿主测试](../integrations/dsh/smoke.mjs)传入与 DSH 相同的作用域，逐项检查 standard、chat、minimal 预设及请求前的上下文刷新，分别验证三种停止分享的方式。保留原有 `fundlix-private-v1` 格式，从公开 alpha.6 和 1.0.0 分别创建库和备份做[升级验证](../integrations/dsh/private-terminal.py)。
- 发布记录以[对应版本](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.0.1)及其 consumer 日志为准。发布授权仍限于原有受保护标签和 npm Trusted Publishing。无需本机 npm 登录。

## 1.0.2 修复新会话取码

[1.0.1 正式验收](https://github.com/hpoenixf/fundlix-pass/actions/runs/52960007131)验证了宿主内的命令和上下文。随后在 Chrome 中发现，DSH Web 0.4.0-rc.2 的欢迎页隐藏了只有斜杠命令的会话记录。命令已执行，使用者却看不到下一步需要的申请码。先发送一条模型消息会引入不必要的披露和费用。

1.0.2 通过 [DSH 的浏览器接口](../integrations/dsh/client.js)在原页面、原会话的输入框上方回显最近一次 `/pass` 结果。它只处理该页面收到的命令回执，按纯文字渲染，不调用模型、不写入剪贴板或浏览器存储。隐藏提示和提示定时消失都不会改变授权。宿主仍会保存命令结果，明文便签预览也会出现在其中。

[浏览器验收](../integrations/dsh/browser.mjs)使用独立测试配置，直接从欢迎页取码，交给 Linux 伪终端核对虚构记录并授权，在网页选择后用终端撤销，再查网页反馈和宿主记录。另由宿主测试检查上下文是否进入指定会话。发布后的证据以[正式版本记录](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.0.2)为准。

这次还观察到 npm 的完整索引与公开 tarball 都已有 1.0.1 时，`npm pack` 仍短暂返回 `ETARGET`。后续 consumer 同时检查安装索引，独立安装 `@latest`，核对签名、来源证明和打包提交。

## 为什么暂时只支持 Linux

原生支持要求终端与宿主能共享**短期、单条、可撤销**的授权。长期安全存储只解决其中一部分。macOS 上已用候选包和真实 DSH CLI 验证 web 配置下的安装、注册和卸载，doctor 正确提示平台不受支持。下表的 macOS 和 Windows 密钥管理结论来自平台接口文档，未做原生私人库验收。

| 系统 | 已有能力 | 对当前产品的判断 |
| --- | --- | --- |
| Linux | [session-keyring](https://man7.org/linux/man-pages/man7/session-keyring.7.html) 可由子进程继承，[内核密钥服务](https://docs.kernel.org/security/keys/core.html)提供权限、超时与撤销。 | 已验证 Ubuntu 24.04、Node.js 24.24.0、系统 keyutils、可信终端和本地文件系统。缺少内核支持时分享不可用。 |
| macOS | [Keychain Services](https://developer.apple.com/documentation/security/keychain-services) 可保护小型秘密。[数据保护钥匙串](https://developer.apple.com/documentation/security/ksecusedataprotectionkeychain)支持本机使用和[解锁时访问](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly)等策略。 | 本机解锁范围与独立授权终端不同。需另行验证签名程序间的访问边界、进程退出、锁屏和限时撤销。不能直接把记录密钥长期留在钥匙串。 |
| Windows | [DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) 通常绑定同一用户与计算机。[Credential Manager](https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentialw) 的 `CRED_PERSIST_SESSION` 可限制到登录会话。 | 登录会话通常长于 5 分钟，也覆盖同一登录内的其他程序。需验证独立进程授权、注销、休眠和撤销的行为，不能仅凭同一登录身份共享。 |

若扩展平台，先在对应系统验证不依赖分享的本机 CLI，包括无回显输入、私有文件权限、文件锁、原子替换和备份恢复，再单独验证授权。不保存主口令，不以明文文件或环境变量替代系统能力。当前不承诺 WSL、容器、跨端同步或自动迁移。
