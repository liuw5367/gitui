#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset CARGO_HOME RUSTUP_HOME RUSTC CARGO RUSTFLAGS
nsh=/opt/homebrew/bin/nsh
"$nsh" check
if [ "$#" -eq 0 ]; then
  "$nsh" test
else
  "$nsh" test App.test.tsx "$@"
fi
"$nsh" build --release -o .nsh/release
