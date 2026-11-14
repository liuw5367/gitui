#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset CARGO_HOME RUSTUP_HOME RUSTC CARGO RUSTFLAGS
nsh=/opt/homebrew/bin/nsh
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
