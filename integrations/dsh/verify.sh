#!/usr/bin/env bash
# Run from integrations/dsh with dsh 0.4.0-rc.2 on PATH.
set -euo pipefail
umask 077
root=$(mktemp -d)
demo=
export DSH_HOME="$root/home"
pid=
stop_host() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=
  fi
}
cleanup() {
  stop_host
  if [[ "$demo" == "$root"/pass-dsh-* ]]; then rm -rf -- "$demo"; fi
  rm -rf -- "$root"
}
trap cleanup EXIT
if [[ $# == 0 ]]; then
  archive="$root/$(npm pack --silent --ignore-scripts --pack-destination "$root")"
  if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]]; then
    node release.mjs preview "$archive"
  fi
else
  archive=$(realpath "$1")
fi
node check-archive.mjs "$archive"
mkdir "$root/consumer"
npm install --prefix "$root/consumer" --ignore-scripts --no-audit --no-fund "$archive"
demo=$(TMPDIR="$root" "$root/consumer/node_modules/.bin/fundlix-dsh-demo")
node -e 'console.log(JSON.stringify([{insert:[{id:"pass-smoke", name:process.cwd()+"/smoke.mjs"}]}]))' >"$root/smoke.yml"
dsh plugin --profile web add "$archive"
unset FUNDLIX_PASS_NOTE FUNDLIX_PASS_DSH FUNDLIX_PASS_PRIVATE
probe() {
  : >"$root/host.log"
  "$@" --patch "$root/smoke.yml" --no-open --port 0 >"$root/host.log" 2>&1 &
  pid=$!
  for ((i=0; i<60; i++)); do
    if grep -q PASS_DSH_SMOKE_OK "$root/host.log"; then
      stop_host
      return 0
    fi
    if grep -q PASS_DSH_SMOKE_FAILED "$root/host.log" || ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 1
  done
  echo 'DSH probe failed or timed out.' >&2
  grep -m1 'PASS_DSH_SMOKE_FAILED' "$root/host.log" >&2 || true
  exit 1
}
probe env FUNDLIX_PASS_DSH="$(cat "$demo/selection.json")" dsh web --patch "$demo/mcp.yml"
echo 'Synthetic MCP + bundle OK'
mkdir "$root/home-user"
note="$root/consumer/node_modules/.bin/fundlix-dsh-note"
echo '使用简体中文，先给结论。' | HOME="$root/home-user" "$note" save work
echo 'unselected' | HOME="$root/home-user" "$note" save second
probe env HOME="$root/home-user" FUNDLIX_PASS_NOTE=work DSH_NOTE_TEST_BIN="$note" dsh web
HOME="$root/home-user" "$note" remove work
echo 'Local note + isolated sessions + replacement OK'
"$root/consumer/node_modules/.bin/fundlix-dsh-memory" doctor
# Exercise the actual published reader/writer in a separate disposable home.
mkdir "$root/legacy" "$root/upgrade"
old=$(npm pack @fundlix/dsh-pass@0.1.0-alpha.6 --ignore-scripts --silent --pack-destination "$root/legacy")
echo "ac955f614da756716be12456821c7117d6ca50faac4f0dadb488b774acfe50c3  $root/legacy/$old" | sha256sum -c -
npm install --prefix "$root/legacy" --ignore-scripts --no-audit --no-fund "$root/legacy/$old"
HOME="$root/upgrade" python3 private-terminal.py upgrade
echo 'Published alpha.6 vault and backup compatible'
mkdir "$root/test-private"
HOME="$root/test-private" python3 private-terminal.py prepare
echo 'Private TTY lifecycle + rotation + backup restore OK'
probe env HOME="$root/test-private" FUNDLIX_PASS_PRIVATE=1 dsh web
echo 'Private approval + selected context + terminal revoke OK'
dsh plugin --profile web remove @fundlix/dsh-pass
dsh web --dump-config >"$root/after.yml"
if grep -q '@fundlix/dsh-pass' "$root/after.yml"; then exit 1; fi
echo 'PASS_DSH_SMOKE_OK (including bundle removal)'
