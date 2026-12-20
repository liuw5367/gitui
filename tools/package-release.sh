#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../apps/desktop"
nsh_bin="$(command -v nsh)"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
version="$(plutil -extract version raw nsh.json)"
grep -Fq "version=\"$version\"" src/settings/release.ts || { echo 'Update release.ts version first'; exit 1; }
[[ "$(uname -m)" == arm64 ]] || exit 1
"$nsh_bin" package --target macos --sign - -o .nsh/package
cd .nsh/package
codesign --verify --deep --strict GitUI.app
archive=GitUI-macos-arm64.zip
ditto -c -k --keepParent GitUI.app "$archive"
echo "v$version"
shasum -a 256 "$archive"
