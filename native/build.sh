#!/usr/bin/env bash
# Local preview only. No Developer ID or notarization claim.
set -euo pipefail
umask 077
test "$(uname -sm)" = "Darwin arm64"
test "$#" -eq 1 && [[ "$1" == /* ]] && [[ ! -e "$1" && ! -L "$1" ]] || exit 2
stage="$(mktemp -d "${TMPDIR:-/tmp}/pass-build.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
HOME="$stage" TMPDIR="$stage" /usr/bin/swiftc -O -target arm64-apple-macosx13.0 \
  -module-cache-path "$stage/modules" "$(dirname "$0")/PassAgent.swift" -o "$1"
chmod 700 "$1"
test "$(/usr/bin/lipo -archs "$1")" = arm64
/usr/bin/codesign --verify --strict "$1"
shasum -a 256 "$1"
