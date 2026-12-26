#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
. ./scripts/test-env.sh
nsh=./scripts/nsh.sh
"$nsh" check
if [ "$#" -eq 0 ]; then
  for suite in tests/*.test.tsx; do
    "$nsh" test "$suite"
  done
else
  "$nsh" test tests/App.test.tsx "$@"
  "$nsh" test tests/Diff.test.tsx "$@"
fi
"$nsh" build --release -o .nsh/release
