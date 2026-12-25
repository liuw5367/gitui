"""差异视图：响应式工具栏、布局切换、选项、最大化、SHA 与活动面板。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.drag("Resize sidebar",{x:48})
await app.waitUntil(() => Number(app.storage()["layout.sidebar"]) > 300)
await app.press("Update workspace")
await app.waitUntil(() => app.texts().includes("Changed files"))
await app.waitUntil(() => app.texts().includes("const value = 0;"))
await app.press("App.tsx")
await app.waitFor("Previous change")
if (!app.layout("Soft wrap off")) throw Error("Diff toolbar is missing soft wrap toggle")
await app.press("Soft wrap off")
await app.waitUntil(() => app.layout("Soft wrap on") && JSON.parse(app.storage()["diff.preferences.v1"]).wrap === true)
await app.press("Soft wrap on")
await app.waitUntil(() => app.layout("Soft wrap off") && JSON.parse(app.storage()["diff.preferences.v1"]).wrap === false)
const pathButton = "Copy path: src/shell/App.tsx"
for (const [width,height] of [[1140,740],[760,740],[1140,480],[760,480]]) {
  await app.setViewport(width,height)
  const path = app.layout(pathButton)
  const previous = app.layout("Previous change")
  const next = app.layout("Next change")
  const stat = app.layout("id:diff-line-stats")
  if (!path || !previous || !next || !stat || [path,previous,next,stat].some(v=>v.hidden || v.clipped) || stat.x >= path.x || next.x < previous.x + previous.width || next.x - previous.x - previous.width > 5 || app.count("Copy diff SHA")) throw Error(JSON.stringify({width,height,path,previous,next,stat}))
  await app.press("Switch to split diff")
  await app.waitFor("Switch to unified diff")
  if (app.menu()?.length) throw Error("Layout switch must not open a menu")
  await app.press("Switch to unified diff")
  await app.waitFor("Switch to split diff")
}
await app.setViewport(1140,740)
await app.press(pathButton)
await app.waitUntil(() => app.clipboard() === "src/shell/App.tsx" && app.texts().includes("Copied to clipboard"))
await app.press("Dismiss")
await app.press("Settings")
await app.press("Diff viewer")
await app.press("Split")
await app.press("Editor")
await app.press("On >> nth=2")
await app.press("Close")
await app.waitUntil(() => JSON.parse(app.storage()["diff.preferences.v1"]).mode === "Split" && JSON.parse(app.storage()["diff.preferences.v1"]).wrap)
await app.wait(250)
SHOT diff-split
await app.press("Maximize")
await app.press("Restore")
await app.press("Maximize")
await app.keyboard.press("Escape")
await app.waitUntil(() => app.texts().includes("History"))
await app.press("Toggle full SHA")
await app.press("Copy full SHA")
if (!app.texts().includes(app.clipboard() ?? "")) throw Error("full SHA display missing")
await app.press("Toggle full SHA")
if (app.clipboard()?.length !== 40) throw Error("full SHA missing")
SHOT feedback
await app.waitUntil(() => app.texts().includes("Copied to clipboard"))
await app.press("Dismiss")
await app.keyboard.press("mod+r")
await app.wait(350)
await app.press("Git output")
await app.waitUntil(() => app.texts().includes("No Git operations yet"))
SHOT output
await app.press("Close Git output")
await app.press("Initial commit")
await app.waitUntil(() => app.texts().includes("const value = 0;"))
await app.setViewport(760,480)
await app.setColorScheme("dark")
await app.wait(400)
SHOT narrow-dark
await app.press("Switch to unified diff")
await app.waitUntil(() => JSON.parse(app.storage()["diff.preferences.v1"]).mode === "Unified")
if (Number(app.storage()["layout.sidebar"]) <= 300) throw Error("narrow window overwrote preferred width")
await app.setViewport(1140,740)
await app.setColorScheme("light")
"""


def run(shots=False):
    with Fixture(scroll=shots) as f:
        run_steps(render(STEPS, {"ROOT": f.repo}, shots), env=f.env)
