#!/bin/bash
set -euo pipefail
out="$1"
notes="${2:-}"
app_name="$(jq -er '.name' nsh.json)"
version="$(jq -er '.version' nsh.json)"
repo="$(jq -er '.updater.github' nsh.json)"
key="${GITUI_UPDATE_KEY:-$HOME/.config/gitui/update-signing/release.secret}"
[[ -s "$key" ]] || { echo "Missing NSH signing key. Set GITUI_UPDATE_KEY." >&2; exit 1; }
mac="$app_name-$version-macos-aarch64.tar.gz"
win="$app_name-$version-windows-x86_64.zip"
test -s "$out/$mac"
test -s "$out/$win"
set -- --key "$key" --base-url "https://github.com/$repo/releases/download/v$version" -o "$out"
if [[ -n "$notes" ]]; then set -- "$@" --notes "$notes"; fi
./scripts/nsh.sh update-manifest "$@" "$out/$mac" "$out/$win"
# 防止清单漏掉任一平台或指向错误版本。
jq -e --arg version "$version" --arg url "https://github.com/$repo/releases/download/v$version" \
  --arg mac "$mac" --arg win "$win" '
  .version == $version and
  .platforms["macos-aarch64"].url == ($url + "/" + $mac) and
  .platforms["windows-x86_64"].url == ($url + "/" + $win)
' "$out/latest.json" >/dev/null
(cd "$out" && shasum -a 256 "$mac" "$win" latest.json latest.json.sig > SHA256SUMS)
