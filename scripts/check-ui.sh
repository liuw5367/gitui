#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
. ./scripts/test-env.sh
nsh=./scripts/nsh.sh
"$nsh" check
# 同一目标共用一次组件编译和宿主检查。
if [ "$#" -eq 0 ]; then
  "$nsh" test tests/*.test.tsx
else
  "$nsh" test tests/App.test.tsx tests/Diff.test.tsx "$@"
fi
"$nsh" build --release -o .nsh/release
