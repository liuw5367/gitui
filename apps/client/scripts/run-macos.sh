#!/usr/bin/env bash
# Build the AskPass helper and launch the NSH TSX app in the macOS development host.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLIENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT_DIR="$(cd "$CLIENT_DIR/../.." && pwd)"

cargo build \
  --manifest-path "$ROOT_DIR/Cargo.toml" \
  --package nsh-app \
  --bin gitui-askpass

export GITUI_ASKPASS_PATH="$ROOT_DIR/target/debug/gitui-askpass"
cd "$CLIENT_DIR"
exec nsh run "$@"
