#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
version="$(plutil -extract version raw nsh.json)"
[[ "$(uname -m)" == arm64 ]] || exit 1
out=".nsh/package/v$version"
# 仅打包时允许 NSH 发现可选的宿主裁剪工具。没有工具链时使用预构建宿主。
nsh package --target macos --sign "${GITUI_SIGN_IDENTITY:--}" -o "$out"
codesign --verify --deep --strict "$out/GitUI.app"
archive="$out/GitUI-$version-macos-aarch64.tar.gz"
test -s "$archive"
[[ "${1:-}" != --archive-only ]] || exit 0
exec bash scripts/release/manifest.sh "$out" "${1:-}"
