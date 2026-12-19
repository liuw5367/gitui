#!/bin/sh
set -eu
cd "$(dirname "$0")/../apps/desktop"
exec sh verify.sh "$@"
