#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p .tmp/shots
. ./scripts/test-env.sh
python3 scripts/integration/run.py shots
