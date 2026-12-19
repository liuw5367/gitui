#!/bin/sh
# 仅使用系统工具和 Homebrew 的预编译 NSH。
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset CARGO_HOME RUSTUP_HOME RUSTC CARGO RUSTFLAGS
for tool in cargo rustc rustup node; do
  if command -v "$tool"; then exit 1; fi
done
cd "$(dirname "$0")"
exec /opt/homebrew/bin/nsh "$@"
