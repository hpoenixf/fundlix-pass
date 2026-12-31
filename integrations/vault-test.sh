#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
if [[ $(uname) == Darwin ]]; then
  sw_vers
  test "$(node -p process.arch)" = arm64
fi
core=$(npm pack --ignore-scripts --silent --pack-destination "$root")
dsh=$(cd integrations/dsh && node pack.mjs "$root")
cd "$root"
shasum -a 256 "$core" "$dsh"
npm install --ignore-scripts --no-audit --no-fund "./$core" "./$dsh"
cd - >/dev/null
python3 integrations/vault-portability.py "$root/node_modules/.bin/fundlix-pass-memory" "$root/node_modules/.bin/fundlix-dsh-memory" "$RUNNER_TEMP/fixture" "$@"
