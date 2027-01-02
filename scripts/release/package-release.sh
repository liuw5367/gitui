#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
app_name="$(jq -er '.name' nsh.json)"
version="$(plutil -extract version raw nsh.json)"
[[ "$(uname -m)" == arm64 ]] || exit 1
out=".nsh/package/v$version"
# nsh-ui 需要将组件编译进宿主，保留 Rust 工具链。
./scripts/nsh.sh package --target macos --sign "${GITUI_SIGN_IDENTITY:--}" -o "$out"
codesign --verify --deep --strict "$out/$app_name.app"
# 更新窗口的“安装并重启”依赖应用权限退出并重新启动，缺少时安装后不会退出。
# 0.1.0 缺少该权限，点击后只记录 JS 权限警告；打包时阻止再次产出无法完成更新的包。
jq -e '.application == true' "$out/$app_name.app/Contents/Resources/nsh/capabilities.json" >/dev/null || {
  echo "Packaged app lacks capabilities.application; installing updates cannot restart the app." >&2
  exit 1
}
for name in LICENSE THIRD_PARTY_NOTICES.md licenses/NSH-APACHE-2.0.txt licenses/portable-pty-MIT.txt licenses/async-channel-MIT.txt licenses/encoding_rs.txt src/ui/LUCIDE-LICENSE; do
  cmp "$name" "$out/$app_name.app/Contents/Resources/nsh/assets/$name"
done
archive="$out/$app_name-$version-macos-aarch64.tar.gz"
test -s "$archive"
[[ "${1:-}" != --archive-only ]] || exit 0
exec bash scripts/release/manifest.sh "$out" "${1:-}"
