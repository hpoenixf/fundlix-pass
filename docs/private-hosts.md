# Pass private memory for local coding agents

For the Apple Silicon 1.2.1 source preview, see the [desktop guide](https://github.com/hpoenixf/fundlix-pass/blob/main/docs/mac-desktop.md).
Use a persistent Codex process on macOS. Closing it retires the request, including before a later CLI resume.
For OpenCode use the [2.0.6 directory](#opencode-206) or the [1.19.6 file](#opencode-1196).

For builds from source after 1.2.1, the private CLI and coding plugins also accept Node 26.11.1 and later 26.x. Use Node 24.24.0 or later 24.x with the published 1.2.1 packages. On Linux the next writer removes interrupted writes inside `.pass-staging`. Older files named `.pass-write-*.tmp` in the vault root may be backups and are preserved.

## Published Linux adapters

Codex CLI 0.180.0 and OpenCode 2.0.6 / 1.19.6 · Linux x64 · plugins 1.2.1.
Both adapters and the terminal CLI ship together via npm. The npm SDK remains
a separate preview. This release supports short, low-sensitivity preferences only.
Start with invented records. Never share credentials, private conversations,
financial records or identifying information. No independent security audit. Use a trusted single-user Linux
machine, trusted plugins and trusted projects. A session binding prevents
accidental cross-session delivery through these adapters. It cannot isolate
hostile code running under your account with access to the same kernel keyring.
Model context, transcripts, tools, logs and subagents may retain or copy a
record after reading. Clearing prevents future reads only.

## Install and enable

With Node 24.24.x, keyutils, util-linux and systemd
password tools installed, use a fresh private directory outside the project.

```bash
keyctl session - bash --noprofile --norc
umask 077
export FUNDLIX_PASS_NODE="$(node -p 'process.execPath')"
export FUNDLIX_PASS_PRIVATE=1
export FUNDLIX_PASS_LANG=en
export PASS_BUILD="$(mktemp -d "$HOME/pass-plugins.XXXXXXXX")"
npm install --prefix "$PASS_BUILD" --ignore-scripts --save-exact \
  @fundlix/pass-plugins@1.2.1
export PATH="$PASS_BUILD/node_modules/.bin:$PATH"
export PASS_PLUGINS="$PASS_BUILD/node_modules/@fundlix/pass-plugins"
fundlix-pass-memory --version  # 1.2.1
fundlix-pass-memory doctor
```

Keep this directory private and outside your workspace. Save PASS_BUILD for the next launch.
For initial testing use a disposable Linux account. Run `fundlix-pass-memory init` only for a
new vault, then `fundlix-pass-memory add`. Try “Prefer TypeScript examples”.
Use two panes started under the same kernel session, e.g. a fresh tmux server
started after the exports. Type approvals yourself in the shell pane.
Never let an agent run approval or unlock commands. Before approving compare
the host, 12-digit session fingerprint, full request code and full text.
Requests last three minutes. Approval gives at most five minutes for one read
in Codex or OpenCode. Request codes alone do not authorize reads.

## Codex CLI

```bash
codex plugin marketplace add "$PASS_PLUGINS"
codex plugin add pass@fundlix
codex
```

Check that the bundled UserPromptSubmit hook is enabled and trusted. Use
the exact prompt `pass request`. The hook blocks this control turn and displays
a terminal command. Some clients, including headless Codex 0.180.0, can
omit the blocked-turn message. In that case take the exact thread ID from
the `thread.started` event in `codex exec --json` and run
`fundlix-pass-memory pending-codex THREAD_ID` in the other terminal. This
looks up only the latest pending request for that thread during its original
three-minute window. It does not unlock the vault or grant access.
In the other pane run `fundlix-pass-memory share CODE`
with the displayed code. Back in the same thread send `pass status CODE`,
`pass read CODE` or `pass clear CODE`. Only read adds data to the model turn.
The JSON-wrapped data is added as developer context. Use only trusted
short fixtures. The adapter refuses output above 1500 UTF-8 bytes including
framing and consumes that approval. In 1.2.0 the terminal
also checks the escaped UTF-8 size before asking for `SHARE`. If it exceeds
the limit, use the same pending request to choose a shorter record before expiry.
Press Return once per line. A second Return within the paste check cancels the input.
If private mode is enabled without a usable absolute Node path, the hook blocks turns until configuration is fixed. Disable private mode or export `FUNDLIX_PASS_NODE` as above,
restart Codex and verify the receipt before attempting a read. The hook rejects explicit subagent
markers. A parent session ID alone cannot establish caller identity. Keep delegation disabled. Never assume child agents are isolated from parent context.
No network MCP server is started. Existing synthetic MCP tools stay separate.

## OpenCode 2.0.6

Use an interactive client in a disposable profile. Run this in the shell with
the exports above. On macOS first follow the desktop guide and start `serve`.
The plural `plugins` field takes a directory. The private server inherits the
current environment and exits with the client. Keep it running through approval.

```bash
OPENCODE_CONFIG_CONTENT="$(node -p 'JSON.stringify({plugins:[process.env.PASS_PLUGINS+"/opencode"]})')" opencode --standalone
```

In a new top-level session ask for `pass_request`. Verify the code in a
separate terminal and type `SHARE` only after reviewing the complete record.
Use `pass_status`, then ask for `pass_read`. OpenCode 2.0.6 exposes its native
permission check through the built-in `question` tool. Choose **Allow once**
for that permission and then **Allow once** under **Questions** when asked to send the selected Pass memory
to send the selected text to the current model. The first permission alone
cannot release a record. An always reply, a refusal, dismissal, missing
permission events, disabled questions or a changed session prevent delivery.
Do not use auto-approval or a noninteractive client. Never enter a password, record or SHARE in this form. If an interrupted prompt remains visible, dismiss it. A late reply cannot authorize the next call. Other questions keep
their existing policy. Child, forked and archived sessions cannot request or read.

OpenCode 2 请用上面的目录启动命令。先在终端核对全文并输入 `SHARE`，
再在同一会话请求 `pass_read`。宿主会先询问 `question` 权限，选仅允许一次，
再核对 Questions 中的 Pass 记忆交付提示，选择「仅允许一次」（Allow once）。不要在自填框输入口令、正文或 SHARE。中断后若仍有旧提示，直接关闭。拒绝或取消不会交付正文，原授权可能仍有效。
用 `pass_clear` 撤销或清理过期请求，再用 `pass_request` 重新申请。
退出独立进程即可移除本次加载。回退到插件 1.2.0 时请用 OpenCode 1.19.6。

If you cancel, the grant can remain active. Revoke with `pass_clear` and
request again. Clear before quitting or switching versions. To roll back
to plugins 1.2.0 use OpenCode 1.19.6 and the file entry below.

## OpenCode 1.19.6

In a clean profile launch with the built file as the local plugin.

```bash
OPENCODE_CONFIG_CONTENT="$(node -p 'JSON.stringify({permission:{pass_read:"ask"},plugin:[require("node:url").pathToFileURL(process.env.PASS_PLUGINS+"/opencode/index.mjs").href]})')" opencode
```

Use a top-level session. The plugin checks its ID and rejects child sessions
or unavailable metadata on request and read. Ask for `pass_request`, then run the displayed share command in your own
terminal. Use `pass_status`, `pass_read` or `pass_clear`. Tool arguments are
empty. The host provides the session ID. A read requests host permission
and can send the record to the provider as tool output. If a request expires
or is cancelled, use `pass_clear` before requesting again. In 1.2.0 a confirmed
absent grant clears the session entry. If the service cannot confirm revocation,
use `fundlix-pass-memory lock` in the terminal.

## DSH and shutdown

The [DSH adapter](https://github.com/hpoenixf/fundlix-pass/tree/main/integrations/dsh) uses the same management
code and vault. Its selected record can be attached repeatedly during the
grant window. Use /pass clear when finished. Run `fundlix-pass-memory revoke CODE`
for one request or `fundlix-pass-memory lock` for all current Pass grants in
this Linux session before exiting. Other kernel sessions are independent.
Remove the Codex plugin with `codex plugin remove pass@fundlix` and restart
OpenCode without the temporary configuration. Keep the vault and backups.

## Upgrade and rollback

Keep the 1.2.0 archive for rollback. Lock active grants, quit both hosts and keep the old installation. Remove
the old Codex plugin and marketplace using `codex plugin remove pass@fundlix`
and `codex plugin marketplace remove fundlix` if registered by this installation.
Install in a fresh directory and review hook trust again. For rollback, repeat
with the prior directory. Never delete the vault during an upgrade.

## Host acceptance

From the [source repository](https://github.com/hpoenixf/fundlix-pass),
build a new directory with `node integrations/host-release.mjs NEW_DIRECTORY`.
The distribution contains the installed runtime only.

In the source checkout run `bash integrations/live-hosts.sh` on a disposable Linux x64 runner with
Node 24.24, keyutils, python3-pexpect, systemd password tools and npm.
It installs pinned CLI versions into a temporary directory and starts a
fresh kernel session for each. Only the synthetic fixture and a loopback
provider are used. OpenCode requests permission for reads in this temporary profile. The test denies one and permits one.
Codex uses its one-invocation hook automation option on the freshly built
plugin in an empty home. This does not exercise interactive hook review or
persist trust. Never run this harness on an unreviewed checkout. Host-side
retention of a previously read record is outside the scope of replay checks.
