# Apple Silicon source preview · 1.2.1 源码安装预览

Linux x64 is supported. On Apple Silicon use only a trusted single-user Mac, a **temporary HOME on local APFS** and invented records. Intel Macs and Windows are unsupported. No independent security audit. No Keychain persistence, Developer ID distribution or notarized binary. Keep Gatekeeper and all host trust checks enabled. Never copy your everyday profile into the test directory.

请使用 Apple Silicon、Node.js 24.24.0 起的 24.x 和 Apple 命令行工具。缺失时运行 `xcode-select --install`，完成系统提示后重试。仅测试虚构记录，切勿复制个人库或日常宿主配置。以下终端使用隔离配置，不改变其他窗口。两包可单独安装，共用一份服务。正式 macOS 支持仍在 [#93](https://github.com/hpoenixf/fundlix-pass/issues/93) 跟踪。

### Source checkout after 1.2.1 · 后续源码

The private vault and both plugin CLIs also accept Node.js 26.11.1 and later 26.x. The published 1.2.1 packages still require Node 24.24.0 or later 24.x. Use Node 24 for the full DSH walkthrough. DSH Web 0.4.0-rc.2 requires at least 26.13.1 on the 26.x line, and its Pass demo SDK dependency declares 24.x only. npm may report `EBADENGINE` for that SDK on 26, and strict engine checks can prevent installation.

当前源码的私人库和两个插件 CLI 也支持 Node 26.11.1 起的 26.x。下方 npm 1.2.1 安装步骤及完整 DSH 验收仍使用 24.24.0 起的 24.x。DSH 宿主在 26.x 上至少要求 26.13.1，演示 SDK 仅声明支持 24.x，严格检查引擎版本时安装可能失败。升级源码后先停止旧服务，重新运行 `setup`，再运行 `serve`，以启用新的服务锁检查。

## Install and run · 安装与启动

Use a fresh shell. The first command prints the temporary directory to reuse in each pane. Review the installed `src/private/PassAgent.swift` or DSH `private/PassAgent.swift` before running setup. Only setup invokes the local compiler.

```bash
umask 077
work="$(mktemp -d)" && work="$(cd "$work" && pwd -P)" && echo "$work"
mkdir -m 700 "$work/home" "$work/codex" "$work/dsh-profile"
cat > "$work/session.sh" <<'SHELL'
export HOME="$work/home" CODEX_HOME="$work/codex" DSH_HOME="$work/dsh-profile"
export PATH="$work/client/node_modules/.bin:$work/deps/node_modules/.bin:$work/v2/node_modules/@opencode/cli-darwin-arm64/bin:$PATH"
export FUNDLIX_PASS_PRIVATE=1 FUNDLIX_PASS_NODE="$(node -p 'process.execPath')"
export PASS_PLUGINS="$work/client/node_modules/@fundlix/pass-plugins"
cd "$work"
SHELL
source "$work/session.sh"
npm install --prefix "$work/client" --ignore-scripts --save-exact @fundlix/pass-plugins@1.2.1 @fundlix/dsh-pass@1.2.1
npm pack @fundlix/dsh-pass@1.2.1 --ignore-scripts
fundlix-pass-memory setup
fundlix-pass-memory doctor
```

For a new vault only, run `fundlix-pass-memory init`. Enter each command separately. 已有库跳过初始化。以下命令逐条输入。

```bash
fundlix-pass-memory add
fundlix-pass-memory serve
```

In each additional shell set `work` to the printed absolute path, then run `source "$work/session.sh"`. Use `fundlix-dsh-memory` for DSH-only installs. Run doctor again and check APFS, terminal, Swift tools and sharing separately. Before serve, sharing should be disabled. Stop with Ctrl+C and rerun serve to restart with no previous grants. If compilation fails, check Command Line Tools, Node, local APFS and permissions. If sharing fails, check desktop login and helper ownership and mode 0700. Local storage remains independent. Use the previous preview variable `FUNDLIX_PASS_MACOS_PREVIEW=1` if needed with older builds. Setting it to 0 disables the preview.

每个新窗口先把 `work` 设为上面打印的路径，再运行 `source "$work/session.sh"`。仅安装 DSH 时使用 `fundlix-dsh-memory`。已有库跳过 init。启动服务前 doctor 应显示分享关闭，启动后应显示 OK。按 Ctrl+C 停止，重新执行 serve 即可重启，旧授权失效。手动使用宿主可能请求真实模型，自动验收使用回环服务。

| System | Host or tool | Observed scope |
| --- | --- | --- |
| macOS 26.4.1 ARM64, Node 24.24.0, npm 11.21.3 | Swift 6.3.1, local APFS, Apple Python 3 | Vault, backups, ACL, terminal, service and process lifetime tests in temporary homes |
| Same Mac | DSH Web 0.4.0-rc.2, pnpm 11.25.0, Chrome | Blank session, terminal approval, selection, clear, restart and removal. Standard included the selected text. Chat and minimal omitted it. No DSH model turn. |
| Same Mac | Codex CLI 0.156.1 | Local marketplace, interactive hook review, persistent app-server, loopback model, status, pending receipt, one read, oversized refusal and clear |
| Same Mac | OpenCode 1.19.6 ARM64 | Four native tools, child refusal, real permission rejection and approval, replay refusal and clear with a loopback model |
| Same Mac | OpenCode 2.0.6 | Native directory plugin, interactive standalone TUI, one-time question permission and Pass form, fork refusal, cancellation, single delivery, clear and expiry with the loopback model. |
| GitHub Actions | macos-15 ARM64 and ubuntu-24.04 | [Vault and restore in both directions](https://github.com/hpoenixf/fundlix-pass/actions/runs/53078236924). [Linux checks](https://github.com/hpoenixf/fundlix-pass/pull/101/checks) use Codex 0.180.0, OpenCode 1.19.6 and DSH Web. |

## Connect a host · 连接宿主

Use the temporary profile above. For local archives use `npm install --prefix "$work/client" --ignore-scripts "$work"/fundlix-*.tgz` with just the two reviewed files instead of the registry install and pack steps. Keep the DSH archive at the path below.

In another pane, load the same session script. Install the pinned hosts you need. Use an existing trusted Codex CLI. Confirm its version before reviewing the local marketplace hook. For DSH, point the documents directory at the disposable home.

```bash
npm install --prefix "$work/deps" --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-rc.2 pnpm@11.25.0
npm install --prefix "$work/v2" --ignore-scripts --no-audit --no-fund @opencode/cli-darwin-arm64@2.0.6
dsh --version
test "$(opencode --version)" = "opencode v2.0.6"
codex --version
mkdir -p "$HOME/Documents"
node -p 'JSON.stringify([{id:"workspace-controller",config:{documentsDirectory:process.env.HOME+"/Documents"}}])' > "$work/desktop.yml"
```

已有 OpenCode 2.0.6 时可以省略 v2 的安装命令。回退时用 `npm install --prefix "$work/v1" --ignore-scripts opencode-darwin-arm64@1.19.6`，再在当前窗口执行 `export PATH="$work/v1/node_modules/opencode-darwin-arm64/bin:$PATH"` 并核对版本。只有当前临时工作区和已核实的 Pass Hook 才能接受信任。

- **DSH** · Set `DSH_HOME="$work/dsh-profile"` and export it. Run `dsh plugin --profile web add "$work/fundlix-dsh-pass-1.2.1.tgz"`, then `dsh web --patch "$work/desktop.yml" --host 127.0.0.1`. Use `/pass request`, approve in your terminal, then `/pass select`, `/pass status`, `/pass clear`.
- **Codex** · Use the [local marketplace steps](private-hosts.md#codex-cli) with the installed PASS_PLUGINS directory. Keep the process running. Use `pass request`, `pass status CODE`, `pass read CODE` and `pass clear CODE`. If you see no receipt, run `fundlix-pass-memory pending-codex THREAD_ID`. Keep delegation disabled. The hook rejects explicit child markers but cannot distinguish a child presented only with the parent ID. The terminal checks the 1500-byte UTF-8 limit including JSON framing before approval. Choose a shorter record with the same pending code. A grant from an older CLI that exceeds the limit is consumed without delivery.
- **OpenCode** · Use the [2.0.6 directory with --standalone](private-hosts.md#opencode-206) or the [1.19.6 file](private-hosts.md#opencode-1196) in a disposable profile. Use `pass_request`, `pass_status`, `pass_read`, `pass_clear`. For 2.0.6 check the question permission and confirm once in the Pass form. After cancelling or expiry, clear the session entry and request again.

## What consent covers · 授权和撤销

Press Return once per input. A second Return during the paste check rejects the line. Run the printed `share` command yourself. Compare the full code, host, session fingerprint and complete text before typing `SHARE`. A code locates a three-minute request. Approval lasts five minutes. Only DSH may reread until expiry. Codex and OpenCode consume before delivery. Terminal previews display text. Host history, tools, model requests, logs and delegated tasks may retain copies. `revoke CODE` cancels one request or grant. `lock` clears every host in this vault's running service. Closing the service clears its memory.

每行只按一次回车，连续回车会被拒绝。Codex 包含 JSON 包装在内最多 1500 字节，超限时可在请求到期前改选短记录。请亲自核对完整原文、请求码和会话指纹，再输入 `SHARE`。请求三分钟有效，批准后五分钟有效。DSH 仅在选择后附带，两个编程宿主只读一次。撤销只约束后续读取。已送入宿主或模型的副本可能保留。服务仅存单条密钥和绑定信息，主口令和全库密钥留在审批进程。进程退出、改库、超时或服务失联后必须重新核验。可信单用户环境仍是前提。

The local socket is inside the 0700 vault directory. Both peers check UID, audit token and matching code identity. This identifies the helper, not every caller under the same account. The service checks the foreground desktop and uses a continuous clock plus wall time. It observes lock, sleep and user-switch notifications. Physical lock, sleep across expiry, reboot and separate-account recovery still need operator verification. No physical memory-erasure guarantee. The ad hoc Keychain probe returned `-34018` (missing entitlement). No long-term device key or plaintext fallback is used. Gatekeeper rejected this ad hoc helper for distribution. Developer ID signing, an entitled Keychain test, notarization and first launch on a clean Mac are deferred until a future binary distribution.

## Upgrade, rollback and removal · 升级、回退与卸载

Back up to a new file with an independent passphrase. Run `verify-backup FILE`, then `lock`, stop the service and quit the hosts. Preserve the prior binaries and encrypted vault. Install a reviewed build in a new directory and repeat the hook review. For an existing vault skip `init`. After stopping serve, run setup from the new package. A changed helper is preserved as `PassAgent.previous-<SHA256>` before atomic replacement. Failed builds leave the existing helper in place. To undo, stop the service and reinstall the previous reviewed source packages and rerun setup. To roll back to plugins 1.2.0, use OpenCode 1.19.6 and its file entry. The v1 vault format is unchanged. On Mac revert to the previous tested local build or disable sharing. Versions before 1.2.0 cannot provide macOS sharing. Keep the same `$work/home` when changing the client directory. Never delete the whole test directory while you still need the vault or backup. Keep the shared helper if either plugin remains.

In the same temporary environment, remove DSH with `dsh plugin --profile web remove @fundlix/dsh-pass`. Remove Codex with `codex plugin remove pass@fundlix` and `codex plugin marketplace remove fundlix`. Restart OpenCode without the temporary plugin configuration. Uninstall the npm packages from the test prefix. Remove only the helper and temporary build files after checking backups.

更换安装目录时沿用同一个 `$work/home`，保留原库和备份。先备份并校验，再锁定授权并退出服务。更新后运行 setup，再运行 serve。回退时从保留的旧版源码包重新运行 setup。最后一个宿主卸载后，停止服务并仅移除已核对的 PassAgent 和 PassAgent.previous-摘要 文件。DSH 用 `dsh plugin --profile web remove @fundlix/dsh-pass`，Codex 用 `codex plugin remove pass@fundlix`，仅在该市场由此次安装创建时再用 `codex plugin marketplace remove fundlix`。OpenCode 移除临时插件配置后重启。卸载客户端可执行 `npm uninstall --prefix "$work/client" @fundlix/pass-plugins @fundlix/dsh-pass`。仅删除本次安装的独立 PassAgent 和临时构建目录，保留加密库及备份。不要删除整个私人目录。

## Reproduce from a reviewed checkout

Use a terminal in the repository root. Install Apple Command Line Tools, Node 24.24.0, Chrome and the tested Codex CLI in the test environment. Keep the same terminal open. The real-time test takes at least eight minutes including the OpenCode expiry check. The Codex test opens the native TUI. Review only the temporary folder and the single `pass@fundlix` UserPromptSubmit hook, then quit with `/quit`. No real API key is required.

在仓库根目录执行。确保测试账户已有 Apple 命令行工具、指定的 Node、Chrome 和 Codex。Codex 弹窗中核对临时目录、插件来源及 Hook 命令，确认后用 `/quit` 退出。不要信任其他目录或插件。脚本通过真实宿主向本机回环服务提交虚构数据。

```bash
set -eu
umask 077
work="$(mktemp -d)"
work="$(cd "$work" && pwd -P)"
export PASS_AGENT="$work/PassAgent" FUNDLIX_PASS_MACOS_PREVIEW=1
bash native/build.sh "$PASS_AGENT"
python3 -m venv "$work/py"
"$work/py/bin/pip" install pexpect==4.9.0
npm install --prefix "$work/deps" --no-audit --no-fund --ignore-scripts @deepseek-ai/dsh@0.4.0-rc.2 pnpm@11.25.0 opencode-darwin-arm64@1.19.6
export PATH="$work/py/bin:$work/deps/node_modules/.bin:$work/deps/node_modules/opencode-darwin-arm64/bin:$PATH"
test "$(opencode --version)" = 1.19.6
printf 'Test directory %s\n' "$work"
node integrations/host-release.mjs "$work/hosts" --npm
npm pack "$work/hosts" --ignore-scripts --pack-destination "$work"
(cd integrations/dsh && node pack.mjs "$work")
python3 integrations/vault-setup.py "$work"/fundlix-*.tgz
node integrations/vault-agent.mjs "$PASS_AGENT"
node integrations/vault-expiry.mjs "$PASS_AGENT"
bash integrations/dsh/verify-macos.sh
bash integrations/live-hosts.sh
```

The scripts terminate the test agents and remove the temporary homes. Keep the printed directory until all manual tests and uninstalls are finished. Both npm archives contain the source only. Keep the build, source revision and SHA-256 together. The preview does not download a helper automatically.
