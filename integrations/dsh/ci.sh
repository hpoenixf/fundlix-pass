#!/usr/bin/env bash
# GitHub-hosted Linux only. No OIDC, model session or personal profile.
set -euo pipefail
export FUNDLIX_PASS_LANG=zh
cd "$(dirname "$0")"
case "$1" in
  preview) test "$#" = 1 ;;
  qualify|consumer) test "$#" = 2 ;;
  *) exit 2 ;;
esac
test "$(node -v)" = v24.24.0
unset NODE_AUTH_TOKEN NPM_TOKEN
export npm_config_userconfig=/dev/null npm_config_registry=https://registry.npmjs.org/
export npm_config_cache="$(mktemp -d)"
if [[ "$1" == consumer ]]; then
  # Try the end-user registry path too, independently of installing the
  # already verified tarball below. No GitHub token or npm login is needed.
  (
    check="$PWD/check-consumer.mjs"
    cd "$(mktemp -d)"
    npm install --save-exact --ignore-scripts --no-audit --no-fund --prefer-online @fundlix/dsh-pass@latest
    npm audit signatures --json --include-attestations > signatures.json
    node "$check" "$2" "${GITHUB_REF_NAME#dsh-v}" "$GITHUB_SHA"
  )
fi
sudo apt-get update
sudo apt-get install -y keyutils python3-pexpect xdg-user-dirs
google-chrome --version
npm install --ignore-scripts --no-audit --no-fund --no-save @deepseek-ai/dsh@0.4.0-rc.2 pnpm@11.25.0 playwright-core@1.66.1
export PATH="$(dirname "$(command -v node)"):$PWD/node_modules/.bin:/usr/bin:$PATH"
test "$(pnpm --version)" = 11.25.0
node -e "const v=require('./node_modules/@deepseek-ai/dsh/package.json').version; require('node:assert/strict').equal(v,require('./package.json').engines.dsh); console.log('DSH Web', v)"
if [[ "$1" != consumer ]]; then
  node --test release.test.mjs
  python3 input-test.py
  keyctl session - env PASS_ISOLATED_KEYRING=1 node --test ../hosts.test.mjs
  keyctl session - env PASS_ISOLATED_KEYRING=1 npm test
fi
if [[ "$1" == preview ]]; then bash ../live-hosts.sh; fi
shift
keyctl session - bash verify.sh "$@"
