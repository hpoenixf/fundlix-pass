# Apple Silicon desktop preview · 1.2.0 候选版

**Unreleased. Use a disposable test account and invented text only.** The npm versions in the main README are for Linux. This preview uses one separately built Swift executable per temporary home. No installation script runs a compiler or modifies your daily agent settings.

**尚未发布。** 请使用独立测试账户和虚构数据。下列脚本使用临时主目录。不要从日常账户复制插件配置、口令或私人库。当前源码构建只有临时签名，不能作为可分发的正式组件。没有独立安全审计。

| System | Host or tool | Observed scope |
| --- | --- | --- |
| macOS 26.4.1 ARM64, Node 24.24.0, npm 11.21.3 | Swift 6.3.1, local APFS, Apple Python 3 | Vault, backups, ACL, terminal, service and process lifetime tests in temporary homes |
| Same Mac | DSH Web 0.4.0-rc.2, pnpm 11.25.0, Chrome | Blank session, terminal approval, selection, clear, restart and removal. Standard included the selected text. Chat and minimal omitted it. No DSH model turn. |
| Same Mac | Codex CLI 0.156.1 | Local marketplace, interactive hook review, persistent app-server, loopback model, status, pending receipt, one read, oversized refusal and clear |
| Same Mac | OpenCode 1.19.6 ARM64 | Four native tools, child refusal, real permission rejection and approval, replay refusal and clear with a loopback model |
| Same Mac | OpenCode 2.0.6 | Unsupported. Its v2 API did not register the v1 plugin. Use a temporary 1.19.6 binary for tests. |
| GitHub Actions | macos-15 ARM64 and ubuntu-24.04 | [Vault and restore in both directions](https://github.com/hpoenixf/fundlix-pass/actions/runs/53078236924). [Linux checks](https://github.com/hpoenixf/fundlix-pass/pull/101/checks) use Codex 0.180.0, OpenCode 1.19.6 and DSH Web. |

## Reproduce from a reviewed checkout

Use a terminal in the repository root. Install Apple Command Line Tools, Node 24.24.0, Chrome and the tested Codex CLI in the test account. Keep the same terminal open. The real-time test takes just over five minutes. The Codex test opens the native TUI. Review only the temporary folder and the single `pass@fundlix` UserPromptSubmit hook, then quit with `/quit`. No real API key is required.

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
node integrations/vault-agent.mjs "$PASS_AGENT"
node integrations/vault-expiry.mjs "$PASS_AGENT"
bash integrations/dsh/verify-macos.sh
bash integrations/live-hosts.sh
```

The scripts terminate the test agents and remove the temporary homes. Keep the printed directory until all manual tests and uninstalls are finished. The helper is outside both npm archives. Keep the build, source revision and SHA-256 together. The preview does not download a helper automatically.

## Use the candidate in a disposable account

Build the two archives from the same checkout. Install both into a new private directory. Use this only in the test account, which must have no existing vault.

```bash
node integrations/host-release.mjs "$work/hosts" --npm
npm pack "$work/hosts" --ignore-scripts --pack-destination "$work"
(cd integrations/dsh && node pack.mjs "$work")
npm install --prefix "$work/client" --ignore-scripts --no-audit --no-fund "$work"/fundlix-*.tgz
mkdir -m 700 "$work/codex" "$work/dsh-profile"
cat > "$work/session.sh" <<'SHELL'
export PATH="$work/client/node_modules/.bin:$work/deps/node_modules/.bin:$work/deps/node_modules/opencode-darwin-arm64/bin:$PATH"
export CODEX_HOME="$work/codex" DSH_HOME="$work/dsh-profile"
export FUNDLIX_PASS_MACOS_PREVIEW=1 FUNDLIX_PASS_PRIVATE=1
export PASS_PLUGINS="$work/client/node_modules/@fundlix/pass-plugins"
export FUNDLIX_PASS_NODE="$(node -p 'process.execPath')"
test "$(node -v)" = v24.24.0 && test "$(opencode --version)" = 1.19.6
SHELL
source "$work/session.sh"
fundlix-pass-memory doctor
fundlix-dsh-memory init
fundlix-pass-memory add
fundlix-pass-memory list
test ! -e "$HOME/.fundlix-private/PassAgent"
install -m 700 "$PASS_AGENT" "$HOME/.fundlix-private/PassAgent"
```

For every new pane, set `work` to the printed absolute test directory, then run `source "$work/session.sh"`. Check that both version tests pass before installing or removing plugins. The manual sessions use the provider you configure in that account. Only the acceptance scripts set up loopback fixtures.

每个新终端都要用刚才打印的临时路径设置 `work`，再执行 `source "$work/session.sh"`，检查 Node、OpenCode 版本及临时配置路径。手动使用的宿主可能请求真实模型。仅自动验收脚本使用回环模型。升级已有测试库时跳过 `init`，先停止服务并保留旧组件，再安装新组件。 In one pane, keep `fundlix-pass-memory serve` in the foreground. In another run `fundlix-dsh-memory doctor` and verify APFS, TTY and sharing separately. If the service fails, check the helper path, ownership, 0700 permissions and desktop login. Vault operations remain available. Run the host in its own pane.

- **DSH** · Set `DSH_HOME="$work/dsh-profile"` and export it. Run `dsh plugin --profile web add "$work/fundlix-dsh-pass-1.2.0.tgz"`, then `dsh web --host 127.0.0.1`. Use `/pass request`, approve in your terminal, then `/pass select`, `/pass status`, `/pass clear`.
- **Codex** · Use the [local marketplace steps](private-hosts.md#codex-cli) with the candidate PASS_PLUGINS directory. Keep the process running. Use `pass request`, `pass status CODE`, `pass read CODE` and `pass clear CODE`. If you see no receipt, run `fundlix-pass-memory pending-codex THREAD_ID`. Keep delegation disabled. The hook rejects explicit child markers but cannot distinguish a child presented only with the parent ID. The terminal checks the 1500-byte UTF-8 limit including JSON framing before approval. Choose a shorter record with the same pending code. A grant from an older CLI that exceeds the limit is consumed without delivery.
- **OpenCode** · Follow the [1.19.6 loading instructions](private-hosts.md#opencode-1196) in a disposable profile. Use `pass_request`, `pass_status`, `pass_read`, `pass_clear`. Check the permission prompt. After cancelling or expiry, clear the session entry and request again.

## What consent covers · 授权和撤销

Press Return once per input. A second Return during the paste check rejects the line. Run the printed `share` command yourself. Compare the full code, host, session fingerprint and complete text before typing `SHARE`. A code locates a three-minute request. Approval lasts five minutes. Only DSH may reread until expiry. Codex and OpenCode consume before delivery. Terminal previews display text. Host history, tools, model requests, logs and delegated tasks may retain copies. `revoke CODE` cancels one request or grant. `lock` clears every host in this vault's running service. Closing the service clears its memory.

每行只按一次回车，连续回车会被拒绝。Codex 包含 JSON 包装在内最多 1500 字节，超限时可在请求到期前改选短记录。请亲自核对完整原文、请求码和会话指纹，再输入 `SHARE`。请求三分钟有效，批准后五分钟有效。DSH 仅在选择后附带，两个编程宿主只读一次。撤销只约束后续读取。已送入宿主或模型的副本可能保留。服务仅存单条密钥和绑定信息，主口令和全库密钥留在审批进程。进程退出、改库、超时或服务失联后必须重新核验。可信单用户环境仍是前提。

The local socket is inside the 0700 vault directory. Both peers check UID, audit token and matching code identity. This identifies the helper, not every caller under the same account. The service checks the foreground desktop and uses a continuous clock plus wall time. It observes lock, sleep and user-switch notifications. Physical lock, sleep across expiry, reboot and separate-account recovery still need operator verification. No physical memory-erasure guarantee. The ad hoc Keychain probe returned `-34018` (missing entitlement). No long-term device key or plaintext fallback is used. Gatekeeper rejected this ad hoc helper for distribution. Developer ID signing, an entitled Keychain test, notarization and first launch on a clean Mac remain release prerequisites.

## Upgrade, rollback and removal · 升级、回退与卸载

Back up to a new file with an independent passphrase. Run `verify-backup FILE`, then `lock`, stop the service and quit the hosts. Preserve the prior binaries and encrypted vault. Install a reviewed build in a new directory and repeat the hook review. For an existing vault skip `init`. Stop the service before moving the old helper aside and installing the new one. To undo, stop the service and restore the previous reviewed helper and companion packages. On Linux, restore the previous DSH 1.1.0 or coding plugins 1.0.0 installation for rollback. The v1 vault format is unchanged. On Mac revert to the previous tested local build or disable sharing. The public Linux packages cannot provide macOS sharing.

In the same temporary environment, remove DSH with `dsh plugin --profile web remove @fundlix/dsh-pass`. Remove Codex with `codex plugin remove pass@fundlix` and `codex plugin marketplace remove fundlix`. Restart OpenCode without the temporary plugin configuration. Uninstall the npm packages from the test prefix. Remove only the helper and temporary build files after checking backups.

先备份并校验，再锁定授权并退出服务。DSH 用 `dsh plugin --profile web remove @fundlix/dsh-pass`，Codex 用 `codex plugin remove pass@fundlix`，仅在该市场由此次安装创建时再用 `codex plugin marketplace remove fundlix`。OpenCode 移除临时插件配置后重启。卸载客户端可执行 `npm uninstall --prefix "$work/client" @fundlix/pass-plugins @fundlix/dsh-pass`。仅删除本次安装的独立 PassAgent 和临时构建目录，保留加密库及备份。不要删除整个私人目录。
