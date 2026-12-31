# Apple Silicon 本地库验收 · #93

仅限源码构建和虚构数据。公开发布的 DSH 1.1.0 与 Codex、OpenCode 1.0.0 仍仅支持 Linux。
本阶段只验证共享加密库和终端，不开放 macOS 记忆分享。不要在个人主目录或日常账号上试用。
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
