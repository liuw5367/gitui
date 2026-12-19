#!/bin/sh
set -eu
cd "$(dirname "$0")/../apps/desktop"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
mkdir -p ../../files.local/shots
/opt/homebrew/bin/nsh test --target macos App.tsx <<'STEPS'
await app.wait(350)
await app.screenshot("../../files.local/shots/workspace.png")
await app.press("Restore workspace state on launch")
await app.wait(400)
await app.screenshot("../../files.local/shots/commit.png")
await app.press("Copy SHA")
await app.wait(200)
await app.screenshot("../../files.local/shots/feedback.png")
await app.press("Dismiss")
await app.keyboard.press("mod+shift+d")
await app.wait(400)
await app.window("gallery").screenshot("../../files.local/shots/gallery.png")
await app.window("gallery").pressClose()
await app.setViewport(780, 510)
await app.setColorScheme("dark")
await app.wait(400)
await app.screenshot("../../files.local/shots/narrow-dark.png")
STEPS
