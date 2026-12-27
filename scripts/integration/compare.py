"""同树不同历史、相同端点、远程引用和分离 HEAD 的原生比较。"""
from scenarios.common import Fixture, run_steps

with Fixture() as f:
    # 与主线有相同文件树，但从共同祖先独立创建提交。
    other = f.git_strip("commit-tree", "HEAD^{tree}", "-p", "HEAD^", "-m", "Independent change")
    f.git("update-ref", "refs/remotes/origin/other", other)
    f.git("branch", "same")
    f.git("switch", "--detach", "-q")
    start = f"""
await app.setViewport(1140,740)
await app.type("Repository path","{f.repo}")
await app.press("Open")
await app.waitFor("Independent change")
"""
    run_steps(start + """
await app.rightClick("Independent change")
await app.chooseMenuItem("Compare with Working Tree")
await app.waitFor("Exit comparison")
await app.press("Exit comparison")
await app.waitFor("Independent change")
await app.rightClick("Independent change")
await app.chooseMenuItem("origin/other > Compare with HEAD")
await app.waitFor("Only in origin/other")
await app.press("Only in origin/other")
await app.waitUntil(()=>!!app.count("Loaded commits 1–1") && app.texts().includes("Independent change") && !app.texts().includes("Update workspace"))
await app.press("Only in Detached")
await app.waitUntil(()=>!!app.count("Loaded commits 1–1") && app.texts().includes("Update workspace") && !app.texts().includes("Independent change"))
await app.press("id:comparison-files")
await app.waitFor("Swap sides")
await app.press("Swap sides")
await app.waitFor("Only in Detached")
await app.press("Exit comparison")
await app.waitFor("Independent change")
await app.rightClick("id:history-list >> Update workspace")
await app.chooseMenuItem("same > Compare with HEAD")
await app.waitFor("Only in same")
await app.press("Only in same")
await app.waitFor("No matching commits")
await app.press("Only in Detached")
await app.waitFor("No matching commits")
await app.press("Exit comparison")
await app.waitFor("Independent change")
""", env=f.env)
