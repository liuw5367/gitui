"""仅在临时仓库准备数据。原生驱动打开真实入口，结束后清理目录。"""
import os
import sys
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
    (repo/"old.txt").write_text("rename me")
    (repo/"logo.bin").write_bytes(bytes(range(256)))
    if "--shots" in sys.argv:
        sample=repo/"scroll.ts"
        rows=[f"const value{i} = {i};\n" for i in range(300)]
        sample.write_text("".join(rows))
    git("add",".")
    git("commit","-qm","Initial commit")
    git("mv","old.txt","新名称.txt")
    git("branch","feature/test")
    file.write_text("const value = 1;\n")
    git("commit","-qam","Update workspace")
    file.write_text("const value = 2;\n")
    git("add",".")
    file.write_text("const value = 3;\nconst extra = true;\n")
    (repo/"new-file.txt").write_text("untracked\n")
    (repo/"logo.bin").write_bytes(bytes(range(255)))
    (repo/"src/shell/Panel.tsx").write_text("export const Panel = true;")
    if "--shots" in sys.argv:
        for i in range(5,300,30):
            rows[i]=f"const value{i} = 999;\n"
        sample.write_text("".join(rows))
    huge = Path(folder) / "history"
    git("init","-q","-b","main",str(huge))
    def generate():
        for i in range(1200):
            title = f"Change {i}"
            yield f"commit refs/heads/main\ncommitter User <user@example.invalid> {1650000000+i} +0000\ndata {len(title)}\n{title}\n\n"
        yield "done\n"
    subprocess.run(["/usr/bin/git","fast-import","--quiet"],cwd=huge,input="".join(generate()),text=True,check=True)
    empty = Path(folder)/"empty"
    git("init","-q","-b","main",str(empty))
    before = git("--no-optional-locks","status","--porcelain","-z")
    index = (repo/".git/index").read_bytes()
    steps = '''
await app.setViewport(1140,740)
await app.type("Repository path","ROOT/src")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("+2") && app.texts().includes("+1"))
await app.waitUntil(() => app.texts().includes("new-file.txt"))
await app.wait(250)
SHOT workspace
await app.type("Draft","draft one")
await app.wait(300)
await app.press("logo.bin")
await app.waitUntil(() => app.texts().includes("Binary file"))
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
await app.wait(250)
await app.press("Branches")
await app.press("feature/test >> nth=0")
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
await app.press("Split")
await app.press("Diff options")
await app.chooseMenuItem("Soft wrap")
await app.waitUntil(() => JSON.parse(app.storage()["diff.preferences.v1"]).wrap)
await app.wait(250)
SHOT diff-split
await app.press("Maximize")
await app.press("Restore")
await app.press("Maximize")
await app.keyboard.press("Escape")
await app.waitUntil(() => app.texts().includes("History"))
await app.press("Toggle full SHA")
await app.press("Copy full SHA")
if (!app.texts().includes(app.clipboard())) throw Error("full SHA display missing")
await app.press("Toggle full SHA")
if (app.clipboard()?.length !== 40) throw Error("full SHA missing")
SHOT feedback
await app.waitUntil(() => app.texts().includes("Copied to clipboard"))
await app.press("Dismiss")
await app.keyboard.press("mod+r")
await app.wait(350)
await app.press("Activity")
await app.waitUntil(() => app.texts().includes("Git operations"))
await app.waitUntil(() => app.texts().includes("Recent commands"))
SHOT activity
await app.press("Close activity")
await app.press("Initial commit")
await app.waitUntil(() => app.texts().includes("const value = 0;"))
await app.setViewport(760,480)
await app.setColorScheme("dark")
await app.wait(400)
SHOT narrow-dark
await app.press("Diff layout")
await app.chooseMenuItem("Unified")
await app.waitUntil(() => JSON.parse(app.storage()["diff.preferences.v1"]).mode === "Unified")
if (Number(app.storage()["layout.sidebar"]) <= 300) throw Error("narrow window overwrote preferred width")
await app.setViewport(1140,740)
await app.setColorScheme("light")
await app.press("Switch repository")
await app.type("Repository path","BIG")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("200+"))
if (app.value("Draft")) throw Error("draft crossed repositories")
await app.press("Load more")
await app.waitUntil(() => app.texts().includes("400+"))
await app.type("Search commits","Change 123")
await app.waitUntil(() => app.texts().includes("Change 123"))
await app.press("Change 123")
await app.waitUntil(() => app.texts().includes("Empty commit"))
await app.press("Switch repository")
await app.type("Repository path","EMPTY")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("main · no commits"))
await app.press("Switch repository")
await app.press("中文 repo")
await app.waitUntil(() => app.texts().includes("Default Changelist"))
await app.waitUntil(() => app.value("Draft") === "draft one")
'''
    shots = "--shots" in sys.argv
    def capture(line):
        if not line.startswith("SHOT "):
            return line
        return f'await app.screenshot("../../files.local/shots/{line[5:]}.png")' if shots else ""
    steps = "\n".join(map(capture, steps.splitlines())).replace("BIG",str(huge)).replace("EMPTY",str(empty))
    if shots:
        navigation = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("scroll.ts"))
await app.press("scroll.ts")
await app.waitUntil(() => app.texts().some(t => t.endsWith(" / 10")))
await app.press("Next change")
await app.press("Diff options")
await app.chooseMenuItem("Expand unchanged")
await app.waitUntil(() => app.texts().includes("const value20 = 20;"))
await app.wait(400)
await app.press("Jump to change 6")
await app.waitUntil(() => app.texts().includes("6 / 10"))
await app.wait(250)
await app.screenshot("../../files.local/shots/diff-navigation.png")
await app.press("Diff options")
await app.chooseMenuItem("Collapse unchanged")
await app.waitUntil(() => app.texts().includes("6 / 10"))
await app.press("Close diff")
"""
        steps += '\nawait app.keyboard.press("mod+shift+d")\nawait app.wait(500)\nawait app.window("gallery").screenshot("../../files.local/shots/gallery.png")\n'
    command = ["/opt/homebrew/bin/nsh","test","--target","macos"]
    if "--history" in sys.argv:
        steps = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.press("Filter Branches")
await app.type("Filter options","feature")
await app.press("Filter refs/heads/feature/test")
await app.press("Authors")
await app.type("Filter options","fixture")
await app.waitUntil(() => app.texts().includes("Test User <fixture@example.invalid>"))
await app.press("Filter Test User <fixture@example.invalid>")
await app.press("Apply")
await app.waitUntil(() => !app.texts().includes("Update workspace") && app.texts().includes("Initial commit"))
await app.press("Filter Authors")
await app.waitUntil(()=>app.texts().includes("Test User <fixture@example.invalid>"))
await app.press("Clear")
await app.press("Apply")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.press("Update workspace")
await app.waitUntil(() => app.texts().includes("Changed files"))
await app.type("Filter files","absent-path-for-reset-check")
await app.waitUntil(() => app.texts().includes("No matching files"))
await app.press("Initial commit")
await app.waitUntil(() => app.texts().includes("old.txt") && !app.texts().includes("No matching files"))
await app.press("Update workspace")
await app.waitUntil(() => app.texts().includes("新名称.txt"))
await app.press("Select commits")
await app.press("Initial commit")
await app.press("Select commits")
await app.waitUntil(() => app.texts().includes("2 commits"))
await app.press("Compare")
await app.waitUntil(() => app.texts().includes("Separate") && app.texts().includes("新名称.txt"))
await app.press("Update workspace")
await app.press("Repository tree")
await app.waitUntil(() => app.texts().includes("Repository files"))
await app.press("新名称.txt")
await app.waitUntil(() => app.texts().includes("rename me"))
await app.press("File history")
await app.waitUntil(() => app.texts().includes("Initial commit") && !app.texts().includes("Loading…"))
await app.press("Initial commit")
await app.waitUntil(() => app.texts().includes("old.txt") && app.texts().includes("rename me"))
await app.press("Exit file history")
await app.press("Update workspace")
await app.press("Repository tree")
await app.waitUntil(() => app.texts().includes("Repository files"))
await app.press("logo.bin")
await app.waitUntil(() => app.texts().includes("Binary file"))
await app.press("Show changes")
await app.waitUntil(() => app.texts().includes("Changed files"))
await app.wait(350)
await app.press("Diff options")
await app.wait(150)
await app.chooseMenuItem("10 context lines")
await app.waitUntil(() => app.texts().includes("const value = 0;"))
await app.wait(350)
await app.press("Diff options")
await app.wait(150)
await app.chooseMenuItem("Ignore whitespace")
await app.waitUntil(() => app.texts().includes("const value = 1;"))
await app.keyboard.press("mod+]")
await app.keyboard.press("mod+[")
await app.setViewport(760,480)
await app.press("Filter Branches")
await app.waitUntil(() => app.texts().includes("Apply"))
await app.keyboard.press("Escape")
await app.waitUntil(() => app.texts().includes("const value = 1;"))
await app.setViewport(1140,740)
await app.press("Switch repository")
await app.type("Repository path","LARGE")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("200+"))
for (const range of ["400+","600+","201–800+","401–1000+","601–1200"]) {
  await app.press("Load more")
  await app.waitUntil(() => app.texts().includes(range))
}
await app.press("Load newer")
await app.waitUntil(() => app.texts().includes("401–1000+"))
await app.press("Latest")
await app.waitUntil(() => app.texts().includes("200+"))
await app.press("Settings")
await app.press("Performance")
await app.press("100")
await app.press("2")
await app.press("Save settings")
await app.waitUntil(()=>!app.texts().includes("Save settings"))
await app.press("Load more")
await app.waitUntil(()=>app.texts().includes("400+"))
await app.press("Refresh")
await app.waitUntil(()=>app.texts().includes("100+"))
for (const range of ["200+","101–300+"]) {
  await app.press("Load more")
  await app.waitUntil(()=>app.texts().includes(range))
}
await app.press("Load newer")
await app.waitUntil(()=>app.texts().includes("200+"))
""".replace("LARGE",str(huge))
    if "--write" in sys.argv:
        def drive(actions):
            start = f"""
await app.setViewport(1140,740)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Default Changelist"))
"""
            subprocess.run([*command,"App.tsx"], text=True, input=start+actions,check=True)
        drive("""
await app.press("Include untracked:new-file.txt")
await app.press("Manage lists")
await app.type("List name","Local edits")
await app.press("Create")
await app.waitUntil(() => app.texts().includes("Local edits"))
await app.press("Move checked here")
await app.waitUntil(() => app.texts().includes("Local edits"))
await app.type("Draft","Only new file")
await app.press("Commit checked")
await app.waitUntil(() => app.texts().includes("Commit succeeded"))
""")
        assert git("show","--pretty=","--name-only","HEAD").strip() == b"new-file.txt"
        assert git("show",":src/shell/App.tsx") == b"const value = 2;\n"
        assert "extra" in file.read_text()
        assert git("diff","--name-only").splitlines() == [b"logo.bin",b"src/shell/App.tsx"]
        hook = repo/".git/hooks/pre-commit"
        hook.parent.mkdir(exist_ok=True)
        hook.write_text("#!/bin/sh\necho rejected >&2\nexit 1\n")
        hook.chmod(0o755)
        git("config","core.hooksPath",str(hook.parent))
        drive("""
await app.press("Include untracked:src/shell/Panel.tsx")
await app.type("Draft","Blocked new file")
await app.press("Commit checked")
await app.waitUntil(() => app.texts().some(t => t.includes("rejected")))
await app.press("Operation details")
await app.waitUntil(() => app.texts().includes("Git operations"))
await app.press("Copy error")
await app.waitUntil(() => app.clipboard()?.includes("rejected"))
await app.keyboard.press("Escape")
await app.waitUntil(() => app.value("Draft") === "Blocked new file")
""")
        assert b"?? src/shell/Panel.tsx" in git("status","--porcelain")
        parent = git("rev-parse","HEAD^")
        drive("""
await app.press("Amend")
await app.waitUntil(() => app.value("Draft") === "Only new file")
await app.type("Draft"," (edited)")
await app.press("Amend commit")
await app.waitUntil(() => app.texts().some(t => t.includes("rejected")))
await app.press("No-verify")
await app.press("Amend commit")
await app.waitUntil(() => app.texts().includes("Amend succeeded"))
""")
        assert git("rev-parse","HEAD^") == parent
        assert b"edited" in git("log","-1","--format=%s")
        assert git("show",":src/shell/App.tsx") == b"const value = 2;\n"
        assert git("show","HEAD:src/shell/App.tsx") == b"const value = 1;\n"
        git("config","core.hooksPath","/dev/null")
        remote = Path(folder)/"local.git"
        git("init","--bare","-q",str(remote))
        git("remote","add","origin",str(remote))
        git("push","-q","-u","origin","main")
        drive("""
await app.press("Include index:src/shell/App.tsx")
await app.type("Draft","Push staged only")
await app.press("Commit actions")
await app.chooseMenuItem("Commit & Push")
await app.waitUntil(() => app.texts().includes("Commit & Push succeeded"))
""")
        assert git("--git-dir="+str(remote),"rev-parse","main") == git("rev-parse","HEAD")
        assert git("show","HEAD:src/shell/App.tsx") == b"const value = 2;\n"
        assert "extra" in file.read_text()
        def action(row, label, result, extra=""):
            drive(f"""
await app.press("Include {row}")
await app.press("Checked file actions")
await app.chooseMenuItem("{label}")
{extra}
await app.waitUntil(() => app.texts().includes("{result} succeeded"))
""")
        action("work:logo.bin","Stage","Stage")
        assert git("diff","--cached","--name-only").strip() == b"logo.bin"
        action("index:logo.bin","Unstage","Unstage")
        assert not git("diff","--cached","--name-only")
        action("work:logo.bin","Discard unstaged changes…","Discard",'await app.waitUntil(() => app.texts().includes("Discard changes")); await app.press("Discard changes")')
        assert (repo/"logo.bin").read_bytes() == bytes(range(256))
        for name in ["scratch.txt","temp[1].txt"]:
            (repo/name).write_text("local")
            action("untracked:"+name,"Add to .gitignore","Ignore")
            git("check-ignore",name)
        git("check-ignore","scratch.txt")
        # 本地远程拒绝更新时，本地提交必须保留，不能自动重试或强推。
        previous = git("rev-parse","HEAD")
        reject = remote/"hooks/pre-receive"
        reject.parent.mkdir(exist_ok=True)
        reject.write_text("#!/bin/sh\nexit 1\n")
        reject.chmod(0o755)
        git("--git-dir="+str(remote),"config","core.hooksPath",str(reject.parent))
        drive("""
await app.press("Include work:src/shell/App.tsx")
await app.type("Draft","Local only")
await app.press("Commit actions")
await app.chooseMenuItem("Commit & Push")
await app.waitUntil(() => app.texts().some(t => t.includes("Committed locally. Push failed")))
""")
        assert git("rev-parse","HEAD^") == previous
        assert git("--git-dir="+str(remote),"rev-parse","main") == previous
        sys.exit(0)
    if "--stress" in sys.argv:
        command += ["--fps", "-v"]
        steps = """
await app.setViewport(1140,740)
await app.type("Repository path","SMALL")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.press("Switch repository")
await app.type("Repository path","LARGE")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("200+"))
await app.press("Switch repository")
await app.press("中文 repo")
await app.waitUntil(() => app.texts().includes("Default Changelist"))
for (let round = 0; round < 10; round++) {
  for (let i = 0; i < 10; i++) {
    await app.waitUntil(() => app.texts().includes("Update workspace"))
    await app.press(i % 2 ? "Update workspace" : "Initial commit")
    await app.waitUntil(() => app.texts().includes(i % 2 ? "const value = 1;" : "old.txt") && app.texts().includes("const value = 0;"))
  }
  await app.press("Switch repository")
  await app.press("history")
  await app.waitUntil(() => app.texts().includes("200+"))
  await app.press("Switch repository")
  await app.press("中文 repo")
  await app.waitUntil(() => app.texts().includes("Default Changelist"))
}
await app.window("main").pressClose()
await app.wait(2500)
""".replace("SMALL",str(repo)).replace("LARGE",str(huge))
        with tempfile.NamedTemporaryFile(mode="w", dir=".", suffix=".test.tsx") as script:
            script.write('''import { open, test } from "nsh/test";
test("repository stress", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1140, height: 740, storage: {} });
''' + steps + "\n}, 180000);\n")
            script.flush()
            subprocess.run([*command, Path(script.name).name], check=True)
    else:
        subprocess.run([*command,"App.tsx"],
                   text=True,input=steps.replace("ROOT",str(repo)),check=True)
    if shots:
        subprocess.run([*command,"App.tsx"], text=True, input=navigation.replace("ROOT",str(repo)), check=True)
        subprocess.run([*command,"GalleryPreview.tsx"], text=True, check=True, input="""
await app.setViewport(850,820)
await app.press("Git details")
await app.waitUntil(() => app.texts().includes("1a527a90"))
await app.press("Operation details >> nth=2")
await app.waitUntil(() => app.texts().includes("Remote branch changed"))
await app.screenshot("../../files.local/shots/gallery-git.png")
await app.press("Diff Viewer")
await app.wait(300)
await app.screenshot("../../files.local/shots/diff-word.png")
await app.press("Character")
await app.press("Unified")
await app.setColorScheme("dark")
await app.wait(300)
await app.screenshot("../../files.local/shots/diff-char-dark.png")
await app.press("File Tree")
await app.waitUntil(() => app.texts().includes("+36"))
await app.screenshot("../../files.local/shots/gallery-files-dark.png")
""")
    assert index == (repo/".git/index").read_bytes()
    assert before == git("--no-optional-locks","status","--porcelain","-z")
