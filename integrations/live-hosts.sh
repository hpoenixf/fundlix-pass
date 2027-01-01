#!/usr/bin/env bash
# PR smoke only. Two disposable Linux keyrings, no npm or model credentials.
set -euo pipefail
cd "$(dirname "$0")"
deps=$(mktemp -d)
trap 'rm -rf "$deps"' EXIT
if [[ $(uname) == Darwin ]]; then
  test "$(uname -m)" = arm64
  node --input-type=module -e "import { macPreview } from '../src/private/platform.mjs'; if (!macPreview) process.exit(1)"
  command -v codex
  codex --version
  npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund opencode-darwin-arm64@1.19.6
  export PATH="$deps/node_modules/opencode-darwin-arm64/bin:$PATH"
  opencode --version
else
  npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund @openai/codex@0.180.0 opencode-linux-x64@1.19.6
fi
export PATH="$deps/node_modules/.bin:$deps/node_modules/opencode-linux-x64/bin:$PATH"
node host-release.mjs "$deps/release" --npm
archive=$(npm pack "$deps/release" --pack-destination "$deps" --ignore-scripts --silent)
npm install --offline --prefix "$deps/consumer" --ignore-scripts --no-audit --no-fund "${PASS_TEST_ARCHIVE:-$deps/$archive}"
export PASS_INSTALLED_HOSTS="$deps/consumer/node_modules/@fundlix/pass-plugins"
test "$("$deps/consumer/node_modules/.bin/fundlix-pass-memory" --version)" = "$(node -p "require('$deps/release/package.json').version")"
if [[ $(uname) == Darwin ]]; then
  for host in opencode codex; do PASS_HOST="$host" python3 -u live-hosts.py; done
  npm install --prefix "$deps/v2" --ignore-scripts --no-audit --no-fund @opencode/cli-darwin-arm64@2.0.6
  PATH="$deps/v2/node_modules/@opencode/cli-darwin-arm64/bin:$PATH" PASS_HOST=opencode2 python3 -u live-hosts.py
  echo 'The historical Linux-only npm 1.0.0 archive has no Darwin backend. Linux CI verifies it separately.'
  exit 0
fi
status=0
exercise() {
for host in codex opencode; do
  echo "Testing $1 $host"
  keyctl session - env PASS_ISOLATED_KEYRING=1 PASS_HOST="$host" timeout 240 python3 -u live-hosts.py || status=1
done
}
exercise candidate
npm install --prefix "$deps/v2" --ignore-scripts --no-audit --no-fund @opencode/cli-linux-x64@2.0.6
keyctl session - env PATH="$deps/v2/node_modules/@opencode/cli-linux-x64/bin:$PATH" \
  PASS_ISOLATED_KEYRING=1 PASS_HOST=opencode2 timeout 240 python3 -u live-hosts.py || status=1
# Also qualify the immutable public npm distribution, independently of the checkout.
npm pack @fundlix/pass-plugins@1.0.0 --pack-destination "$deps/consumer" --ignore-scripts --silent
public="$deps/consumer/fundlix-pass-plugins-1.0.0.tgz"
echo "7dfa79b43e103ce0c4ec3c9953f2de9d3e717c4f690a1cce07151e9362bdc602  $public" | sha256sum -c -
npm install --offline --prefix "$deps/public" --ignore-scripts --no-audit --no-fund "$public"
export PASS_INSTALLED_HOSTS="$deps/public/node_modules/@fundlix/pass-plugins"
exercise npm-1.0.0
exit "$status"
