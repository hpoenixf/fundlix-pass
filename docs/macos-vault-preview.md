# Apple Silicon 本地库验收 · #93

1.2.0 随包提供源码预览，仅限临时 HOME 和虚构数据。旧版 DSH 1.1.0 与编码插件 1.0.0 仅支持 Linux。
此脚本仅验证共享加密库和终端，未启动授权服务时必须拒绝分享。另见[Swift 服务和宿主验收](mac-desktop.md)。不要在个人主目录或日常账号上试用。
不要将安装成功或 CI 通过视为已完成桌面 Keychain、锁屏和睡眠验收。

在隔离的 Apple Silicon 测试账户中使用 Node.js 24.24.0、Python 3 和本地 APFS。
在仓库根目录运行，以下脚本只对临时 HOME 操作。保留终端中的版本和 SHA-256 即可。

```bash
(
  set -eu
  umask 077
  export RUNNER_TEMP="$(mktemp -d)"
  trap 'rm -rf "$RUNNER_TEMP"' EXIT
  bash integrations/vault-test.sh
  bash integrations/vault-test.sh restore
)
```

脚本在独立进程中设置 `FUNDLIX_PASS_MACOS_PREVIEW=1`，随后退出。它安装本地打包的两个 CLI，
验证文件权限、共享锁与独占锁、错误口令、8192 字节正文、口令轮换、备份损坏拒绝、
删除与新目录恢复。两条命令在同一机器执行只覆盖本机往返。CI 另用 Linux 与 macOS
交换一次性测试备份，逐一比较记录标识及正文。测试口令公开，严禁把个人数据放进测试目录。
仅在 Apple Silicon、支持的 Node 版本、显式开关和本地 APFS 同时满足时开放本地库。
系统无法确认卷类型或文件锁时会停止。取消输入后请确认终端回显恢复。

维护者仍须验收独立账户、突发断电与重启恢复、Keychain 和原生授权服务、锁屏和睡眠撤销、
三宿主、签名与公证。进度见 [#93](https://github.com/hpoenixf/fundlix-pass/issues/93)。

## 本机预检与故障恢复

使用系统的 `/usr/bin/python3 -I -B` 和标准库 ctypes 调用 Darwin 元数据接口。
若系统 Python 缺失，先安装 Apple Command Line Tools（`xcode-select --install`），然后在交互终端运行 `doctor`。
主目录和备份父目录应由当前用户持有，禁止组或其他人写入。主目录可保留系统默认的单条拒绝 ACL。
私人目录须为 0700，文件须为 0600 且只有一个硬链接，两者均不可有扩展 ACL。
检查与读取使用同一个打开的文件描述符。仍须信任本机账户和上级目录，勿在同步盘或共享可写路径中使用。

读锁可共享，写锁冲突立即返回，审批事务最多等待两秒。写入中断后先读回原库，
下一次独占写操作会清理库内遗留的密文暂存文件。若备份在建立硬链接后中断，
先把完整备份复制到新的独立文件，确认权限为 0600，执行 `verify-backup` 并核对记录，再清理遗留文件。
