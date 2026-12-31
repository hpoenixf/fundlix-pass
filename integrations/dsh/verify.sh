#!/usr/bin/env bash
# Run from integrations/dsh with dsh 0.4.0-rc.2 on PATH.
set -euo pipefail
umask 077
root=$(node demo.mjs)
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
  rm -rf -- "$root"
}
trap cleanup EXIT
archive=$(npm pack --silent --pack-destination "$root")
dsh plugin --profile web add "$root/$archive"
# Only this test combines the live MCP and pinned native paths.
touch "$root/host.log"
FUNDLIX_PASS_DSH="$(cat "$root/selection.json")" \
  dsh web --patch "$root/mcp.yml" --patch "$root/smoke.yml" \
  --no-open --port 0 >"$root/host.log" 2>&1 &
pid=$!
for ((i=0; i<60; i++)); do
  if grep -q PASS_DSH_SMOKE_OK "$root/host.log"; then
    stop_host
    dsh plugin --profile web remove @fundlix/dsh-pass
    dsh web --dump-config >"$root/after.yml"
    if grep -q '@fundlix/dsh-pass' "$root/after.yml"; then exit 1; fi
    echo 'PASS_DSH_SMOKE_OK (including bundle removal)'
    exit 0
  fi
  if grep -q PASS_DSH_SMOKE_FAILED "$root/host.log" || ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
# Never print the web login URL from the host log.
echo 'DSH probe failed or timed out. Check DSH version and run the manual probe.' >&2
grep -m1 'PASS_DSH_SMOKE_FAILED' "$root/host.log" >&2 || true
exit 1
