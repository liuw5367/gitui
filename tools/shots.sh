#!/bin/sh
set -eu
cd "$(dirname "$0")/../apps/desktop"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
mkdir -p ../../files.local/shots
/opt/homebrew/bin/nsh test --target macos App.tsx <<'STEPS'
await app.wait(350)
await app.screenshot("../../files.local/shots/workspace.png")
await app.keyboard.press("mod+shift+d")
await app.wait(400)
await app.window("gallery").screenshot("../../files.local/shots/gallery.png")
STEPS
