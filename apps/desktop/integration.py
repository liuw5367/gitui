"""仅在临时仓库准备数据。原生驱动打开真实入口，结束后清理目录。"""
import os
from pathlib import Path
import subprocess
import tempfile

os.chdir(Path(__file__).resolve().parent)
with tempfile.TemporaryDirectory(prefix="gitui-", dir="/private/tmp") as folder:
    repo = Path(folder) / "中文 repo"
    repo.mkdir()

    def git(*args):
        return subprocess.check_output(["/usr/bin/git",*args],cwd=repo)

    git("init","-q","-b","main")
    git("config","user.name","Test User")
    git("config","user.email","fixture@example.invalid")
    git("config","commit.gpgsign","false")
    git("config","core.hooksPath","/dev/null")
    file = repo / "src/shell/App.tsx"
    file.parent.mkdir(parents=True)
    file.write_text("const value = 0;\n")
    git("add",".")
    git("commit","-qm","Initial commit")
    git("branch","feature/test")
    file.write_text("const value = 1;\n")
    git("commit","-qam","Update workspace")
    file.write_text("const value = 2;\n")
    git("add",".")
    file.write_text("const value = 3;\nconst extra = true;\n")
    (repo/"new-file.txt").write_text("untracked\n")
    before = git("--no-optional-locks","status","--porcelain","-z")
    index = (repo/".git/index").read_bytes()
    steps = '''
await app.setViewport(1140,740)
await app.type("Repository path","ROOT/src")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("+2") && app.texts().includes("+1"))
await app.waitUntil(() => app.texts().includes("new-file.txt"))
await app.press("new-file.txt")
await app.waitUntil(() => app.texts().includes("untracked"))
await app.press("Close diff")
await app.press("Staging")
await app.press("App.tsx >> nth=0")
await app.waitUntil(() => app.texts().includes("const extra = true;"))
await app.press("App.tsx >> nth=1")
await app.waitUntil(() => app.texts().includes("const value = 1;"))
await app.press("Close diff")
await app.waitUntil(() => app.texts().includes("Staged"))
await app.press("Changelists")
await app.waitUntil(() => app.texts().includes("Default Changelist"))
await app.press("Branches")
await app.press("feature/test >> nth=0")
await app.waitUntil(() => app.texts().includes("Local · 2"))
await app.waitUntil(() => app.texts().includes("Initial commit"))
await app.press("Update workspace")
await app.waitUntil(() => app.texts().includes("Changed files"))
await app.waitUntil(() => app.texts().includes("const value = 0;"))
await app.press("Split")
await app.press("Maximize")
await app.press("Restore")
await app.press("Copy full SHA")
if (app.clipboard()?.length !== 40) throw Error("full SHA missing")
await app.keyboard.press("mod+r")
await app.wait(350)
await app.press("Activity")
await app.waitUntil(() => app.texts().includes("Git operations"))
await app.press("Close activity")
await app.press("Initial commit")
await app.waitUntil(() => app.texts().includes("Changed files"))
'''
    subprocess.run(["/opt/homebrew/bin/nsh","test","--target","macos","App.tsx"],
                   text=True,input=steps.replace("ROOT",str(repo)),check=True)
    assert index == (repo/".git/index").read_bytes()
    assert before == git("--no-optional-locks","status","--porcelain","-z")
