"""多仓库切换：草稿隔离、历史分页、提交搜索与分支定位。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.type("Draft","draft one")
await app.press("Expand all")
await app.waitFor("new-file.txt")
await app.press("new-file.txt")
await app.waitFor("untracked")
await app.press("Switch repository")
await app.waitFor("Forget repository")
const results = app.layout("id:repository-results")
const forget = app.layout("Forget repository")
const gutter = results && forget ? results.x + results.width - forget.x - forget.width : 0
if (gutter < 12 || gutter > 14) throw Error("Repository close button needs scrollbar space: "+JSON.stringify({results,forget,gutter}))
await app.type("Repository path","BIG")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("1200") && app.count("Loaded commits 1–200")>0)
if (app.value("Draft")) throw Error("draft crossed repositories")
await app.rightClick("Change 1199")
await app.chooseMenuItem("Check Out Detached HEAD")
await app.waitUntil(()=>app.texts().includes("Detached") && app.count("Current HEAD")===1)
await app.scroll("id:history-list",5200)
await app.waitUntil(() => app.texts().includes("1200") && app.count("Loaded commits 1–400")>0)
await app.type("Search commits","Change 123")
await app.waitUntil(() => app.texts().includes("Change 123"))
await app.press("Change 123")
await app.waitUntil(() => app.texts().includes("Empty commit"))
await app.press("Switch branch")
await app.type("Find branch","older")
await app.press("Locate in history")
await app.waitUntil(()=>app.texts().includes("Change 701") && app.texts().includes("Change 700") && app.texts().includes("Change 699"))
await app.press("Switch repository")
await app.type("Repository path","EMPTY")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("main · no commits"))
if(app.value("Search commits") || app.texts().includes("Change 123")) throw Error("History crossed repositories")
await app.press("Switch repository")
await app.waitUntil(()=>app.texts().includes("中文 repo"))
await app.press("中文 repo")
await app.waitUntil(() => app.texts().includes("Changes"))
await app.waitUntil(() => app.value("Draft") === "draft one")
await app.waitFor("untracked")
await app.press("Branches")
await app.waitFor("feature")
await app.press("Local/feature")
await app.waitUntil(()=>app.count("Locate refs/heads/feature/test")>0)
await app.press("Switch repository")
await app.type("Repository path","EMPTY")
await app.press("Open")
await app.waitFor("main · no commits")
await app.press("Switch repository")
await app.press("中文 repo")
await app.waitUntil(()=>app.count("Locate refs/heads/feature/test")>0)
"""


def run(shots=False):
    with Fixture(huge=True, empty=True) as f:
        run_steps(
            render(STEPS, {"ROOT": f.repo, "BIG": f.huge_repo, "EMPTY": f.empty_repo}, shots),
            env=f.env,
        )
