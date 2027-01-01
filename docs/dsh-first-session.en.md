# First successful DSH Pass session (1.2.2)

Start with a fictional preference, such as “Prefer TypeScript in code examples.” Keep storage and sharing separate. This is an unofficial integration, not a DeepSeek product.

For the [Apple Silicon source preview](mac-desktop.md), use `fundlix-dsh-memory setup` and `serve` in a temporary home. The steps below cover Linux x64. Press Return once per hidden line.

## Scope and safety

Use trusted, single-user Linux, Node.js 24.24.0 or later 24.x, npm, `flock` and `systemd-ask-password`. DSH sharing was qualified on DSH Web 0.4.0-rc.2 with `/usr/bin/keyctl` and a usable read/write kernel session keyring. The plugin has not received an independent security audit; use only low-sensitivity text you can recreate. Do not use passwords, secrets, financial records, another person's private information, shared hosts or untrusted plugins.

Install keyutils on Debian or Ubuntu with `sudo apt-get install keyutils` for sharing. Node 24.24.0 is the tested CI baseline.

## 1. Install and store one record

For this exercise use an existing, dedicated empty local test account under your control, or another approved isolated test environment. Run in Bash as an ordinary user in a new installation directory. A new install directory alone does not isolate the vault. Stop on any error; do not use an existing vault for this exercise.

```bash
export FUNDLIX_PASS_LANG=en
node --version
mkdir -p "$HOME/fundlix-dsh-1.2.2"
cd "$HOME/fundlix-dsh-1.2.2"
npm pack @fundlix/dsh-pass@1.2.2 --ignore-scripts
npm install --prefix "$PWD" --ignore-scripts --no-audit --no-fund ./fundlix-dsh-pass-1.2.2.tgz
export PATH="$PWD/node_modules/.bin:$PATH"
fundlix-dsh-memory --version
fundlix-dsh-memory doctor
```

Expect version 1.2.2 and Linux, Node.js, flock and systemd-ask-password shown as OK. Keep the npm archive; compare its checksum with the [release record](https://github.com/hpoenixf/fundlix-pass/releases/tag/dsh-v1.2.2) if needed. If the optional keyring is unavailable, local vault management still works; `visible` alone does not establish that sharing is ready.

**Existing vault?** Skip initialization; back up with your current version, then run verify-backup, list and show ID with the new version before editing. Check older long records against their originals for truncation. For a genuinely new vault, run one command at a time:

```bash
fundlix-dsh-memory init
fundlix-dsh-memory add
fundlix-dsh-memory list
```

Choose an independent long passphrase at the terminal prompt, then add the invented TypeScript preference. Record the returned 32-character record ID. Do not enter your passphrase or record text in chat, shell arguments, or environment variables. At this point the record is stored locally and has not been shared.

## 2. Make a recoverable backup

Create the backup on local POSIX storage supporting hard links and mode 0600. Copy the encrypted file to removable media only after verification. Use a different backup passphrase and a new file:

```bash
fundlix-dsh-memory backup "$PWD/first.backup"
fundlix-dsh-memory verify-backup "$PWD/first.backup"
```

For a one-record vault expect one decryptable record. Verification checks readability and integrity, not whether the copy is the latest. Keep the original and store an independent backup on separate media; practice restoration only into an empty vault in a separate local account, using a local copy owned by that account with mode 0600. Run `fundlix-dsh-memory restore FILE`, choose a different vault passphrase and check list and show ID.

## 3. Start your first DSH session

You may stop here and manage the local vault without DSH or a model account. To try sharing, install the verified host in the same directory with an independent configuration:

```bash
npm install --prefix "$PWD" --save-exact --ignore-scripts --no-audit --no-fund pnpm@11.25.0 @deepseek-ai/dsh@0.4.0-rc.2
export PATH="$PWD/node_modules/.bin:$PATH"
export DSH_HOME="$PWD/.dsh-pass-profile"
dsh plugin --profile web add "$PWD/fundlix-dsh-pass-1.2.2.tgz"
keyctl session - bash --noprofile --norc
```

If the keyring is unsupported or unwritable, stop at the local vault; do not weaken permissions. The last command starts a new Bash. Run the following in that same Bash:

```bash
unset FUNDLIX_PASS_NOTE FUNDLIX_PASS_DSH
umask 077
host_log=$(mktemp) || exit 1
FUNDLIX_PASS_PRIVATE=1 dsh web --host 127.0.0.1 --no-open --port 0 >"$host_log" 2>&1 &
host_pid=$!
tail -f "$host_log"
```

Press Ctrl+C to stop tail after the URL appears. Leave the host running. Treat the log as private. Open only the local loopback URL printed by the host. Never forward a login link.

1. In a blank DSH Web conversation, use the **standard** preset. Enter `/pass help` and check that the feedback appears above the input box.
2. Enter `/pass request`. The prompt contains a command with a 32-character request code, valid for three minutes.
3. In the same Bash that launched DSH, paste the displayed `fundlix-dsh-memory share CODE` command unchanged. Choose a record by number. Review the full text. Confirm `SHARE` only if you agree to disclose the record to the model. The five-minute grant begins on confirmation.
4. In the original conversation A, enter `/pass select`, then `/pass status`. Open an unrelated conversation B; without explicit authorization it does not inherit this grant.
5. Run `/pass clear` in A to stop future context attachment for that conversation. To clear this plugin's grants in the current keyring, use `fundlix-dsh-memory lock` in the same Bash. Use `/pass status` to recheck. Hiding a prompt does not change authorization.

These steps do not require a model request. A selected grant means future optional context **may** include the text; it does not prove a model has received or followed it. DSH can retain commands and results. Revocation cannot retrieve previous messages, provider copies, caches or already assembled requests.

When done, clear grants and stop the host you started in this terminal:

```bash
fundlix-dsh-memory lock
kill "$host_pid"
wait "$host_pid" || true
rm -f -- "$host_log"
exit
```

Remove the plugin with `dsh plugin --profile web remove @fundlix/dsh-pass` from the same configuration without deleting the vault or backup. For upgrades or existing data, consult the [full pinned guide](https://github.com/hpoenixf/fundlix-pass/blob/dsh-v1.2.2/integrations/dsh/README.md).

## 4. What to report when trying the guide

If you report a problem, include your Linux distribution, Node and DSH versions, the first step that did not match the expected state, and whether A was selected, B remained unselected, and clearing A stopped future attachment. Do not share record contents, credentials, request codes, login links, or raw logs.

Paste one line only. Bracketed paste waits for the closing marker. On older terminals, input arriving after 150 ms of silence following Enter can reach the shell. Use Ctrl+U before Enter to reset invalid input. Lock and stop running hosts before upgrading. The new lock clears all updated Pass hosts in this kernel session.
