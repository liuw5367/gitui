"""仅在临时仓库构造第二父、符号引用和仅有标签的历史。"""
import os
import subprocess
import tempfile
from pathlib import Path

os.chdir(Path(__file__).resolve().parents[2])
with tempfile.TemporaryDirectory(dir="/private/tmp") as root:
    def git(*args):
        return subprocess.check_output(["/usr/bin/git", *args], cwd=root).decode().strip()

    git("init", "-qb", "main")
    git("config", "user.name", "Fixture")
    git("config", "user.email", "fixture@example.invalid")
    git("config", "core.hooksPath", "/dev/null")

    def commit(name):
        (Path(root)/name).write_text(name+"\n")
        git("add", ".")
        git("commit", "-qm", name)

    commit("Ancestor")
    git("checkout", "-qb", "topic")
    commit("Secondary")
    git("checkout", "-q", "main")
    commit("Primary")
    git("merge", "-q", "--no-ff", "topic", "-m", "Joined")
    git("update-ref", "refs/remotes/origin/main", "main")
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
    for i in range(10):
        git("branch", "feature/long-branch-"+str(i), "main")
    git("tag", "release", "topic")
    git("checkout", "-q", "--detach")
    commit("Unreachable")
    git("tag", "isolated")
    git("checkout", "-q", "main")
    second = git("rev-parse","--short=8","topic")
    steps = """
await app.setViewport(960,670)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Secondary")
await app.press("Secondary")
await app.waitFor("Show All (13)")
await app.press("Show All (13)")
await app.waitFor("Hide")
await app.waitUntil(()=>app.texts().some(s=>s.includes("origin/main") && s.includes("topic") && !s.includes("HEAD")))
await app.press("Hide")
await app.waitFor("Show All (13)")
await app.press("Unreachable")
await app.waitFor("No containing branches")
await app.press("Primary")
await app.press("Ancestor")
await app.waitFor("Show All (13)")
await app.press("Advanced filters")
await app.press("Merges")
await app.press("Apply")
await app.waitUntil(()=>!!app.layout("Loaded commits 1–1") && !app.texts().includes("Ancestor") && app.texts().includes("Joined"))
await app.press("Clear filters")
await app.waitFor("Ancestor")
await app.press("Advanced filters")
await app.type("History path","Primary")
await app.press("Apply")
await app.waitUntil(()=>app.texts().includes("Primary") && !app.texts().includes("Secondary"))
await app.press("Clear filters")
await app.waitFor("Secondary")
"""
    steps += """
await app.press("Joined")
await app.waitFor("Show All (12)")
await app.press("SECOND")
await app.waitFor("Show All (13)")
await app.press("Children")
await app.waitFor("Show All (12)")
await app.press("History back")
await app.waitFor("Show All (13)")
await app.press("History forward")
await app.waitFor("Show All (12)")
await app.type("Search commits","Secondary")
await app.waitUntil(()=>!app.texts().includes("Joined") && app.texts().includes("Secondary"))
await app.press("Secondary")
await app.waitFor("Show All (13)")
await app.press("Go to HEAD")
await app.waitFor("Show All (12)")
await app.press("History back")
await app.waitUntil(()=>app.value("Search commits")==="Secondary" && !!app.layout("Show All (13)"))
"""
    subprocess.run(["/opt/homebrew/bin/nsh", "test", "--target", "macos", "tests/DesktopPreview.tsx"],
                   input=steps.replace("ROOT", root).replace("SECOND",second), text=True, check=True)
