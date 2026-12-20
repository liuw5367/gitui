#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../apps/desktop"
nsh_bin="$(command -v nsh)"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
version="$(plutil -extract version raw nsh.json)"
repo="$(plutil -extract updater.github raw nsh.json)"
key="${GITUI_UPDATE_KEY:-$HOME/.config/gitui/update-signing/release.secret}"
[[ -r "$key" ]] || { echo "Missing NSH signing key. Set GITUI_UPDATE_KEY." >&2; exit 1; }
[[ "$(uname -m)" == arm64 ]] || exit 1
out=".nsh/package/v$version"
"$nsh_bin" package --target macos --sign "${GITUI_SIGN_IDENTITY:--}" -o "$out"
codesign --verify --deep --strict "$out/GitUI.app"
archive="$out/GitUI-$version-macos-aarch64.tar.gz"
"$nsh_bin" update-manifest --key "$key" --base-url "https://github.com/$repo/releases/download/v$version" -o "$out" "$archive"
shasum -a 256 "$archive" "$out/latest.json"
