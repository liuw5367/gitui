#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p files.local/shots
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
python3 scripts/integration/integration.py --shots
