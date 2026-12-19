#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p files.local/shots
exec tools/check-ui.sh --target macos
