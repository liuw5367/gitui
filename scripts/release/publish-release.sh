#!/bin/bash
set -euo pipefail

tag="$1"
commit="$2"
notes="$3"
out="$4"
app_name="$(jq -er '.name' nsh.json)"
archive="$out/$app_name-${tag#v}-macos-aarch64.tar.gz"
assets=("$archive" "$out/$app_name-${tag#v}-windows-x86_64.zip" "$out/SHA256SUMS" "$out/latest.json" "$out/latest.json.sig")
while read -r digest file; do
  if [[ "$file" == "$app_name-${tag#v}-"*.patch ]]; then assets+=("$out/$file"); fi
done < "$out/SHA256SUMS"
for file in "$notes" "${assets[@]}"; do test -s "$file"; done

(cd "$out" && shasum -a 256 -c SHA256SUMS)

# 草稿保留目标提交，即使 GitHub 尚未创建标签。
releases="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100")"
existing="$(jq -c --arg tag "$tag" 'map(.[]) | map(select(.tag_name == $tag)) | first // empty' <<< "$releases")"
refs="$(git -c 'credential.helper=!gh auth git-credential' ls-remote --tags origin "refs/tags/$tag" "refs/tags/$tag^{}")"
remote_tag="$(awk -v tag="refs/tags/$tag" '$2==tag {id=$1} $2==tag "^{}" {peeled=$1} END {print (peeled ? peeled : id)}' <<< "$refs")"
if [[ -n "$remote_tag" && "$remote_tag" != "$commit" ]]; then
  echo "Refusing to move $tag from $remote_tag to $commit" >&2
  exit 1
fi

if [[ -n "$existing" ]]; then
  if [[ -z "$remote_tag" ]] && ! jq -e --arg sha "$commit" '.target_commitish == $sha' <<< "$existing" >/dev/null; then
    echo "Existing release $tag does not target $commit" >&2
    exit 1
  fi
  if ! jq -e '.draft' <<< "$existing" >/dev/null; then
    if jq -e '.prerelease' <<< "$existing" >/dev/null; then
      echo "Existing $tag is already public as a prerelease" >&2
      exit 1
    fi
    echo "Release $tag already exists; leaving its assets untouched"
    exit 0
  fi
else
  gh release create "$tag" --draft --target "$commit" --title "$app_name $tag" --notes-file "$notes"
fi

# 重跑只覆盖同一草稿的附件。上传全部成功后才公开。
gh release upload "$tag" "${assets[@]}" --clobber
gh release edit "$tag" --notes-file "$notes" --draft=false --prerelease=false --latest
