"""工作区页面：文件树、差异预览、暂存视图、提交详情与布局调整。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT/src")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("src/shell"))
if(app.texts().includes("App.tsx")) throw Error("Working tree should start collapsed")
await app.press("Expand all")
await app.waitUntil(() => app.texts().includes("+2") && app.texts().includes("+1"))
await app.waitUntil(() => app.texts().includes("new-file.txt"))
if (app.texts().includes("?")) throw Error("Untracked new files must display as A")
if (!app.texts().includes("A")) throw Error("New file status A is missing")
await app.wait(250)
SHOT workspace
await app.press("logo.bin")
await app.waitUntil(() => app.texts().includes("Binary file"))
await app.press("new-file.txt")
await app.waitUntil(() => app.texts().includes("untracked"))
await app.press("Branches")
await app.waitFor("Local/feature")
await app.press("Changes")
await app.waitUntil(() => app.texts().includes("untracked"))
await app.press("Close diff")
await app.press("Staging")
await app.press("Expand all")
await app.press("App.tsx")
await app.waitUntil(() => app.texts().includes("const extra = true;"))
await app.waitFor("Code diff")
if (app.count("Code diff")!==1) throw Error("Expected a single native DiffView")
await app.waitUntil(() => app.texts().includes("const value = 1;"))
await app.press("Close diff")
await app.waitFor("Git Staging Area")
await app.press("Changelists")
await app.waitUntil(() => app.texts().includes("Changes"))
await app.wait(250)
await app.press("Branches")
await app.waitUntil(()=>app.texts().includes("feature") && !app.count("Locate refs/heads/feature/test"))
await app.press("Local/feature")
await app.press("Locate refs/heads/feature/test")
await app.waitUntil(() => app.texts().includes("Local · 2"))
await app.waitUntil(() => app.texts().includes("Initial commit"))
await app.press("Update workspace")
await app.waitUntil(() => app.texts().includes("Changed files"))
await app.waitUntil(() => app.texts().includes("const value = 0;"))
await app.wait(300)
SHOT commit
await app.drag("Resize sidebar",{x:48})
await app.waitUntil(() => Number(app.storage()["layout.sidebar"]) > 300)
await app.drag("Resize history",{y:45})
await app.waitUntil(() => Number(app.storage()["layout.historyRatio"]) > 0.53)
SHOT resized
await app.press("新名称.txt")
await app.waitUntil(() => app.texts().includes("Renamed without text changes"))
await app.press("App.tsx")
await app.waitFor("Previous Change")
"""


def run(shots=False):
    with Fixture(scroll=shots) as f:
        run_steps(render(STEPS, {"ROOT": f.repo}, shots), env=f.env)
