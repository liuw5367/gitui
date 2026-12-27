#!/bin/bash
# 上一正式版可能只有一个平台。只保留有对应摘要且校验通过的归档。
set -euo pipefail
tag="$1"
dest="$2"
name="$(jq -er '.name' nsh.json)"
mkdir "$dest"
cd "$dest"
if ! gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern SHA256SUMS; then
  echo "::warning::No previous checksums available. Publishing full archives only."
  exit 0
fi
for platform in macos-aarch64.tar.gz windows-x86_64.zip; do
  file="$name-${tag#v}-$platform"
  expected="$(awk -v file="$file" '$2 == file {print $1}' SHA256SUMS)"
  if [[ -z "$expected" ]] || ! gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern "$file"; then
    echo "::warning::No verified base for $platform. Skipping this delta."
    continue
  fi
  actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  [[ "$actual" == "$expected" ]] || { echo "Checksum mismatch: $file" >&2; exit 1; }
  mkdir -p verified
  mv "$file" verified/
done
