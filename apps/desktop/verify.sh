#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset CARGO_HOME RUSTUP_HOME RUSTC CARGO RUSTFLAGS
nsh=/opt/homebrew/bin/nsh
"$nsh" check
if [ "$#" -eq 0 ]; then
  # 原生压力测试在当前目录临时生成脚本，不能交给无头宿主。
  for suite in *.test.tsx; do
    case "$suite" in tmp*.test.tsx) continue ;; esac
    "$nsh" test "$suite"
  done
else
  "$nsh" test App.test.tsx "$@"
  "$nsh" test Diff.test.tsx "$@"
fi
"$nsh" build --release -o .nsh/release
