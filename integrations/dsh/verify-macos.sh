#!/usr/bin/env bash
# Apple Silicon desktop, no model or account. Every profile belongs to this run.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
test "$(uname -sm)" = "Darwin arm64"
node --input-type=module -e "import { macPreview } from '../../src/private/platform.mjs'; if (!macPreview) process.exit(1)"

root=$(mktemp -d)
root=$(cd "$root" && pwd -P)
pid=
agent=
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  if [[ -n "$agent" ]]; then kill "$agent" 2>/dev/null || true; wait "$agent" || true; fi
  rm -rf "$root"
}
trap cleanup EXIT
export HOME="$root/test-private" DSH_HOME="$root/home" FUNDLIX_PASS_MACOS_PREVIEW=1 FUNDLIX_PASS_LANG=zh
test "$(dsh --version)" = 0.4.0-rc.2
mkdir -p "$HOME/Documents" "$DSH_HOME" "$root/consumer"
archive="${PASS_TEST_DSH_ARCHIVE:-$root/$(node pack.mjs "$root")}"
node check-archive.mjs "$archive"
npm install --prefix "$root/consumer" --ignore-scripts --no-audit --no-fund "$archive" playwright-core@1.66.1
cp browser.mjs private-terminal.py "$root/consumer/"
dsh plugin --profile web add "$archive" >"$root/install.log" 2>&1
python3 private-terminal.py prepare
"$root/consumer/node_modules/.bin/fundlix-dsh-memory" setup
(cd "$HOME/.fundlix-private"; exec ./PassAgent serve) &
agent=$!
export FUNDLIX_PASS_PRIVATE=1
node - "$root" <<'JS'
const fs = require('node:fs');
const root = process.argv[2];
const patch = [{id:'workspace-controller',config:{documentsDirectory:process.env.HOME+'/Documents'}}];
fs.writeFileSync(root+'/desktop.yml',JSON.stringify(patch));
patch.push({insert:[{id:'pass-smoke',name:process.cwd()+'/smoke.mjs'}]});
fs.writeFileSync(root+'/smoke.yml',JSON.stringify(patch));
JS
start() {
  dsh web --patch "$root/$1.yml" --host 127.0.0.1 --no-open --port 0 >"$root/host.log" 2>&1 &
  pid=$!
  for i in {1..60}; do
    if grep -q 'http://127[.]0[.]0[.]1:' "$root/host.log"; then return; fi
    kill -0 "$pid"; sleep 1
  done
  exit 1
}
stop() {
  kill "$pid"; wait "$pid" || true; pid=
}
start desktop
node "$root/consumer/browser.mjs" "$root/host.log"
test -d "$HOME/Documents/deepseek-harness/default-workspace"
stop
start smoke
for i in {1..150}; do
  if grep -q PASS_DSH_SMOKE_OK "$root/host.log"; then break; fi
  if grep -q PASS_DSH_SMOKE_FAILED "$root/host.log"; then exit 1; fi
  kill -0 "$pid"; sleep 1
done
grep -q PASS_DSH_SMOKE_OK "$root/host.log"
stop
dsh plugin --profile web remove @fundlix/dsh-pass >"$root/remove.log" 2>&1
dsh web --dump-config >"$root/after.yml"
if grep -q '@fundlix/dsh-pass' "$root/after.yml"; then exit 1; fi
echo 'DSH Mac desktop: blank Web, restart, standard/chat/minimal, isolation, refresh, lock, rotate and uninstall OK'
