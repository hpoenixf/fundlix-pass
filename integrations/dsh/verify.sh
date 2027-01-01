#!/usr/bin/env bash
# Run from integrations/dsh with dsh 0.4.0-rc.2 on PATH.
set -euo pipefail
umask 077
export FUNDLIX_PASS_LANG=zh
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
  archive="$root/$(node pack.mjs "$root")"
  if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]]; then
    node release.mjs preview "$archive"
  fi
else
  archive=$(realpath "$1")
fi
node check-archive.mjs "$archive"
mkdir "$root/consumer"
npm install --prefix "$root/consumer" --ignore-scripts --no-audit --no-fund "$archive"
core=$(cd ../.. && npm pack --ignore-scripts --silent --pack-destination "$root")
npm install --prefix "$root/core" --offline --ignore-scripts --no-audit --no-fund "$root/$core"
python3 shared-terminal.py "$root/core/node_modules/.bin/fundlix-pass-memory" "$root/consumer/node_modules/.bin/fundlix-dsh-memory"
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
memory="$root/consumer/node_modules/.bin/fundlix-dsh-memory"
test "$("$memory" --version)" = "$(node -p "require('./package.json').version")"
"$memory" --help
"$memory" doctor
# Exercise the actual published reader/writer in a separate disposable home.
upgrade() {
  local legacy="$root/legacy-$1" home="$root/upgrade-$1" old
  mkdir "$legacy" "$home"
  old=$(npm pack "@fundlix/dsh-pass@$2" --ignore-scripts --silent --pack-destination "$legacy")
  echo "$3  $legacy/$old" | sha256sum -c -
  npm install --prefix "$legacy" --ignore-scripts --no-audit --no-fund "$legacy/$old"
  HOME="$home" python3 private-terminal.py upgrade "$1"
  echo "Published $2 vault and backup compatible"
}
upgrade alpha 0.1.0-alpha.6 ac955f614da756716be12456821c7117d6ca50faac4f0dadb488b774acfe50c3
upgrade stable 1.0.0 f12faf510541d120dadd2324b5ae3f4ffba2edd1096e0f01e94a6b332dc21a09
upgrade patch 1.0.1 aff1e939d0e4ebb6a6d84cc21a4ffe138e9354f8374651ef67eb6411c81fbfd1
upgrade previous 1.0.2 49b941f101f2151c644a25a65ce308dab1f83a739928223be223775dfc3fb5cd
upgrade current 1.1.0 570460ae2b06277276f0e3696a06f70a5cd366d364295ea0d19cfbdaf726d009
upgrade v120 1.2.0 74c271e3f4c2a5b1644659d3b6fdc7723de57af6ebe853b239e4518b0bb52a35
upgrade v121 1.2.1 83257a2b9230b12f9106be026bacc98ec0dfdae2882f5a43b67d5328c909e4f4
mkdir "$root/test-private"
HOME="$root/test-private" python3 private-terminal.py prepare
echo 'Private TTY lifecycle + rotation + backup restore OK'
# Open the Web UI before any host probe creates sessions. DSH only sets up
# its first workspace in a profile without any existing session headers.
mkdir -p "$root/test-private/.config" "$root/test-private/Documents"
echo 'XDG_DOCUMENTS_DIR="$HOME/Documents"' > "$root/test-private/.config/user-dirs.dirs"
test "$(env -i PATH="$PATH" HOME="$root/test-private" xdg-user-dir DOCUMENTS)" = "$root/test-private/Documents"
env -i PATH="$PATH" HOME="$root/test-private" DSH_HOME="$DSH_HOME" LANG=C.UTF-8 FUNDLIX_PASS_PRIVATE=1 \
  dsh web --host 127.0.0.1 --no-open --port 0 >"$root/browser.log" 2>&1 &
pid=$!
for ((i=0; i<60; i++)); do
  if grep -q 'http://127[.]0[.]0[.]1:' "$root/browser.log"; then break; fi
  kill -0 "$pid"
  sleep 1
done
HOME="$root/test-private" node browser.mjs "$root/browser.log"
stop_host
probe env FUNDLIX_PASS_DSH="$(cat "$demo/selection.json")" dsh web --patch "$demo/mcp.yml"
echo 'Synthetic MCP + bundle OK'
mkdir "$root/home-user"
note="$root/consumer/node_modules/.bin/fundlix-dsh-note"
echo '使用简体中文，先给结论。' | HOME="$root/home-user" "$note" save work
echo 'unselected' | HOME="$root/home-user" "$note" save second
probe env HOME="$root/home-user" FUNDLIX_PASS_NOTE=work DSH_NOTE_TEST_BIN="$note" dsh web
HOME="$root/home-user" "$note" remove work
echo 'Local note + isolated sessions + replacement OK'
probe env HOME="$root/test-private" FUNDLIX_PASS_PRIVATE=1 dsh web
echo 'Private approval + standard/chat/minimal scopes + refresh + clear/revoke/lock/rotate OK'
dsh plugin --profile web remove @fundlix/dsh-pass
dsh web --dump-config >"$root/after.yml"
if grep -q '@fundlix/dsh-pass' "$root/after.yml"; then exit 1; fi
echo 'PASS_DSH_SMOKE_OK (including bundle removal)'
