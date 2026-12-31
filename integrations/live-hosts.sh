#!/usr/bin/env bash
# PR smoke only. Two disposable Linux keyrings, no npm or model credentials.
set -euo pipefail
cd "$(dirname "$0")"
deps=$(mktemp -d)
trap 'rm -rf "$deps"' EXIT
npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund @openai/codex@0.180.0 opencode-linux-x64@1.19.6
export PATH="$deps/node_modules/.bin:$deps/node_modules/opencode-linux-x64/bin:$PATH"
node host-release.mjs "$deps/release"
archive=$(npm pack "$deps/release" --pack-destination "$deps" --ignore-scripts --silent)
npm install --offline --prefix "$deps/consumer" --ignore-scripts --no-audit --no-fund "$deps/$archive"
export PASS_INSTALLED_HOSTS="$deps/consumer/node_modules/@fundlix/pass-plugins"
test "$("$deps/consumer/node_modules/.bin/fundlix-pass-memory" --version)" = 1.0.0
status=0
for host in codex opencode; do
  echo "Testing $host"
  keyctl session - env PASS_ISOLATED_KEYRING=1 PASS_HOST="$host" timeout 240 python3 -u live-hosts.py || status=1
done
exit "$status"
