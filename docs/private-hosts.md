# Pass private memory for local coding agents

Source preview for testing with invented records only. The Codex and OpenCode
packages are local builds, not npm releases. Use a trusted single-user Linux
machine, trusted plugins and trusted projects. A session binding prevents
accidental cross-session delivery through these adapters. It cannot isolate
hostile code running under your account with access to the same kernel keyring.
Model context, transcripts, tools, logs and subagents may retain or copy a
record after reading. Clearing prevents future reads only.

## Build and enable

In the repository root with Node 24.24.x, keyutils, util-linux and systemd
password tools installed, use a fresh private directory outside the project.

```bash
keyctl session - bash --noprofile --norc
umask 077
export FUNDLIX_PASS_NODE="$(node -p 'process.execPath')"
export FUNDLIX_PASS_PRIVATE=1
export FUNDLIX_PASS_LANG=en
export PASS_BUILD="$(mktemp -d "$HOME/pass-preview.XXXXXXXX")"
node integrations/build-hosts.mjs "$PASS_BUILD/plugins"
npm pack --ignore-scripts --pack-destination "$PASS_BUILD"
npm install --prefix "$PASS_BUILD" --ignore-scripts --offline "$PASS_BUILD/fundlix-pass-0.1.0-alpha.2.tgz"
export PATH="$PASS_BUILD/node_modules/.bin:$PATH"
fundlix-pass-memory doctor
```

Use a disposable Linux account. Run `fundlix-pass-memory init` only for a
new vault, then `fundlix-pass-memory add`. Try “Prefer TypeScript examples”.
Use two panes started under the same kernel session, e.g. a fresh tmux server
started after the exports. Type approvals yourself in the shell pane.
Never let an agent run approval or unlock commands. Before approving compare
the host, 12-digit session fingerprint, full request code and full text.
Requests last three minutes. Approval gives at most five minutes for one read
in Codex or OpenCode. Request codes alone do not authorize reads.

## Codex CLI

```bash
codex plugin marketplace add "$PASS_BUILD/plugins"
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
framing and consumes that approval. The hook rejects explicit subagent
markers. A parent session ID alone cannot establish caller identity. Do not
enable delegation or use real records until host isolation has been verified.
No network MCP server is started. Existing synthetic MCP tools stay separate.

## OpenCode 1.19.6

In a clean profile launch with the built file as the local plugin.

```bash
OPENCODE_CONFIG_CONTENT="$(node -p 'JSON.stringify({plugin:[require("node:url").pathToFileURL(process.env.PASS_BUILD+"/plugins/opencode/index.mjs").href]})')" opencode
```

Ask for `pass_request`, then run the displayed share command in your own
terminal. Use `pass_status`, `pass_read` or `pass_clear`. Tool arguments are
empty. The host provides the session ID. A read requests host permission
and can send the record to the provider as tool output. If a request expires
or is cancelled, use pass_clear before requesting again.

## DSH and shutdown

The [DSH adapter](../integrations/dsh/README.md) uses the same management
code and vault. Its selected record can be attached repeatedly during the
grant window. Use /pass clear when finished. Run `fundlix-pass-memory revoke CODE`
for one request or `fundlix-pass-memory lock` for all current Pass grants in
this Linux session before exiting. Other kernel sessions are independent.
Remove the Codex plugin with `codex plugin remove pass@fundlix` and restart
OpenCode without the temporary configuration. Keep the vault and backups.

## Host acceptance

Run `bash integrations/live-hosts.sh` on a disposable Linux x64 runner with
Node 24.24, keyutils, python3-pexpect, systemd password tools and npm.
It installs pinned CLI versions into a temporary directory and starts a
fresh kernel session for each. Only the synthetic fixture and a loopback
provider are used. OpenCode allows the test tools in this temporary profile.
Codex uses its one-invocation hook automation option on the freshly built
plugin in an empty home. This does not exercise interactive hook review or
persist trust. Never run this harness on an unreviewed checkout. Host-side
retention of a previously read record is outside the scope of replay checks.
