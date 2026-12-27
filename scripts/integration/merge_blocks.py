"""三栏冲突解决仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
env = dict(os.environ, GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL="/dev/null",
           GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="Test", GIT_COMMITTER_NAME="Test",
           GIT_AUTHOR_EMAIL="a@example.invalid", GIT_COMMITTER_EMAIL="a@example.invalid")


def git(*args):
    return subprocess.check_output([GIT, *args], cwd=repo, env=env, text=True).strip()


def drive(actions, ready="Working tree clean"):
    start = f"""
await app.setViewport(1100,720)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Seed") && app.texts().includes("{ready}"))
await app.wait(300)
"""
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],
                   text=True,input=start+actions,env=env,check=True)


def choose_blocks(raw, picks):
    """按 Git 合并标记的实际左右内容拼接期望结果，与 UI 选择顺序解耦。"""
    lines = raw.decode().splitlines(keepends=True)
    out = []
    i = 0
    block = 0
    while i < len(lines):
        line = lines[i]
        if line.startswith("<<<<<<<"):
            i += 1
            left = []
            while i < len(lines) and not (lines[i].startswith("|||||||") or lines[i].startswith("=======")):
                left.append(lines[i])
                i += 1
            if lines[i].startswith("|||||||"):
                while i < len(lines) and not lines[i].startswith("======="):
                    i += 1
            i += 1
            right = []
            while i < len(lines) and not lines[i].startswith(">>>>>>>"):
                right.append(lines[i])
                i += 1
            i += 1
            out.extend(left if picks[block] == "left" else right)
            block += 1
        else:
            out.append(line)
            i += 1
    assert block == len(picks), (block, picks)
    return "".join(out).encode()


for style in sys.argv[1:] or ["merge","diff3","zdiff3","rebase","cherry-pick","stash","auto","auto-diff3","inline","full","suggestion","stress"]:
    with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-blocks-") as folder:
        repo=Path(folder)
        git("init","-qb","main")
        git("config","merge.conflictStyle","diff3" if style=="auto-diff3" else style if style in ["diff3","zdiff3"] else "merge")
        file=repo/"例 test.txt"
        Path("files.local/shots").mkdir(parents=True,exist_ok=True)
        if style=="stress":
            def large(label):
                return "".join(f"{label} {i}\n"+"".join(f"gap {i} {n}\n" for n in range(12)) for i in range(100))
            file.write_text(large("base"))
            git("add",".")
            git("commit","-qm","Seed")
            git("switch","-qc","topic")
            file.write_text(large("right"))
            git("commit","-qam","Right")
            git("switch","-q","main")
            file.write_text(large("left"))
            git("commit","-qam","Left")
            assert subprocess.run([GIT,"merge","topic"],cwd=repo,env=env).returncode==1
            original=file.read_bytes()
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("100 unresolved"))
await app.press("Maximize")
await app.setViewport(900,620)
await app.setColorScheme("dark")
await app.wait(300)
await app.press("Unlink scrolling")
await app.waitFor("Link scrolling")
await app.press("Link scrolling")
for (const pane of ["Left context", "Right context"]) {
  await app.scroll(pane, -240)
  await app.scroll(pane, 120)
}
for (let n=0;n<10;n++) await app.press("Next conflict")
await app.waitUntil(()=>app.texts().includes("11 / 100"))
await app.wait(450)
if (!app.texts().includes("11 / 100")) throw Error("Scrolling changed the active conflict")
if (app.texts().includes("Draft")) throw Error("Navigation should not create a merge draft")
await app.press("Conflict navigation")
await app.chooseMenuItem("Next unresolved")
await app.waitUntil(()=>app.texts().includes("12 / 100"))
await app.press("Previous conflict")
await app.waitUntil(()=>app.texts().includes("11 / 100"))
await app.wait(350)
await app.screenshot("files.local/shots/merge-stress-dark.png")
await app.press("Block actions")
await app.chooseMenuItem("Accept right block")
await app.waitUntil(()=>app.value("Result").includes("right 10\\n") && app.texts().includes("99 unresolved"))
await app.press("Undo block")
await app.waitUntil(()=>app.texts().includes("100 unresolved"))
await app.press("Soft Wrap off")
await app.waitFor("Soft Wrap on")
await app.waitUntil(()=>!!app.layout("Accept left block >> nth=0"))
await app.press("Block actions")
await app.chooseMenuItem("Accept left block")
await app.waitUntil(()=>app.value("Result").includes("left 10\\n"))
await app.press("Close diff")
await app.press("Review conflicts")
await app.waitUntil(()=>app.value("Result").includes("left 10\\n") && app.texts().includes("99 unresolved"))
""","Conflicts")
            assert file.read_bytes()==original and git("ls-files","-u")
            continue
        if style=="suggestion":
            for branch,value in [("base","a=1, b=2"),("topic","a=1, b=3"),("main","a=4, b=2")]:
                if branch=="topic":
                    git("switch","-qc","topic")
                if branch=="main":
                    git("switch","-q","main")
                file.write_text(value+"\n")
                git("add",".")
                git("commit","-qm","Seed" if branch=="base" else branch)
            assert subprocess.run([GIT,"merge","topic"],cwd=repo,env=env).returncode==1
            original=file.read_bytes()
            drive("""
await app.press("Review conflicts")
await app.waitFor("Merge suggestion")
await app.press("Merge suggestion")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.type("Result","manual ")
await app.waitFor("Confirm manual edits")
if (app.enabled("Undo block") || app.enabled("Apply result")) throw Error("Manual edits exposed a stale action")
await app.press("Confirm manual edits")
await app.waitUntil(()=>app.enabled("Apply result") && app.value("Result").includes("manual "))
""","Conflicts")
            assert file.read_bytes()==original and git("ls-files","-u")
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.value("Result")==="a=1, b=2\\n")
await app.press("Ignore left block")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
if (app.enabled("Apply result")) throw Error("Ignoring one side should not permit applying the base")
await app.press("Merge suggestion")
await app.waitUntil(()=>app.value("Result")==="a=4, b=3\\n")
await app.press("Conflict view")
await app.press("Compare sides")
await app.waitFor("Conflict file diff")
await app.press("Conflict view")
await app.press("Result vs base")
await app.waitFor("Review result")
await app.press("Conflict view")
await app.press("Result vs right")
await app.waitFor("Review result")
await app.press("Conflict view")
await app.press("Common ancestor")
await app.waitUntil(()=>app.value("Common ancestor")==="a=1, b=2\\n")
await app.press("Back to merge")
await app.waitUntil(()=>app.value("Result")==="a=4, b=3\\n")
await app.press("Block actions")
await app.chooseMenuItem("Both: right then left")
await app.waitUntil(()=>app.value("Result")==="a=1, b=3\\na=4, b=2\\n")
await app.press("Block actions")
await app.chooseMenuItem("Reset block")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.keyboard.press("mod+shift+a")
await app.waitFor("Find Action")
await app.type("Find Action","合并建议")
await app.waitFor("Run Apply Merge Suggestion")
await app.keyboard.press("Enter")
await app.waitUntil(()=>app.value("Result")==="a=4, b=3\\n")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
            assert file.read_bytes()==b"a=4, b=3\n" and git("show",":"+file.name)=="a=4, b=3"
            continue
        if style.startswith("auto"):
            file.write_text("title\na\nb\nlast\n")
            git("add",".")
            git("commit","-qm","Seed")
            git("switch","-qc","topic")
            file.write_text("title\na\nB\nlast\n")
            git("commit","-qam","Right")
            git("switch","-q","main")
            file.write_text("title\nA\nb\nlast\n")
            git("commit","-qam","Left")
            assert subprocess.run([GIT,"merge","topic"],cwd=repo,env=env).returncode==1
            original=file.read_bytes()
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.waitUntil(()=>app.value("Result")==="title\\nA\\nB\\nlast\\n")
await app.waitUntil(()=>!app.layout("Accept left block") && !app.layout("Ignore left block"))
await app.press("Maximize")
await app.wait(400)
await app.screenshot("files.local/shots/merge-auto.png")
""","Conflicts")
            assert file.read_bytes()==original and git("ls-files","-u")
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.press("Apply result")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
            assert file.read_bytes()==b"title\nA\nB\nlast\n"
            assert git("show",":"+file.name)=="title\nA\nB\nlast" and not git("ls-files","-u")
            continue
        def content(a,b):
            return ("prefix\n"+a+"\n"+"".join(f"line {i}\n" for i in range(15))+b+"\nend").encode()
        file.write_bytes(content("a","b"))
        git("add",".")
        git("commit","-qm","Seed")
        git("switch","-qc","topic")
        file.write_bytes(content("topic one","topic two"))
        if style=="stash":
            git("stash","push","-m","saved")
        else:
            git("commit","-qam","Topic edit")
        git("switch","-q","main")
        file.write_bytes(content("main one","main two"))
        git("commit","-qam","Main edit")
        args=["stash","apply"] if style=="stash" else [style if style in ["rebase","cherry-pick"] else "merge","topic"]
        assert subprocess.run([GIT,*args],cwd=repo,env=env).returncode==1
        file.write_bytes(file.read_bytes().replace(b"prefix",b"manual"))
        raw=file.read_bytes()
        if style=="inline":
            expected=choose_blocks(raw,["right","left"])
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.waitUntil(()=>app.texts().includes("1 / 2"))
await app.press("Next conflict")
await app.waitUntil(()=>app.texts().includes("2 / 2"))
await app.press("Previous conflict")
await app.waitUntil(()=>app.texts().includes("1 / 2"))
await app.press("Maximize")
await app.wait(300)
const undoBlock = app.layout("Undo block")
const redoBlock = app.layout("Redo block")
const prevConflict = app.layout("Previous conflict")
const conflictPosition = app.layout("id:merge-change-position")
const nextConflict = app.layout("Next conflict")
const collapseBlock = app.layout("Collapse Unchanged Lines")
if (!undoBlock || !redoBlock || !prevConflict || !conflictPosition || !nextConflict || !collapseBlock || undoBlock.x >= redoBlock.x || redoBlock.x >= prevConflict.x || prevConflict.x + prevConflict.width > conflictPosition.x || conflictPosition.x + conflictPosition.width > nextConflict.x || collapseBlock.x <= nextConflict.x) throw Error("Conflict toolbar order is wrong: "+JSON.stringify({undoBlock,redoBlock,prevConflict,conflictPosition,nextConflict,collapseBlock}))
if (!app.layout("Soft Wrap off")) throw Error("Conflict toolbar is missing soft wrap toggle")
await app.press("Soft Wrap off")
await app.waitUntil(() => app.layout("Soft Wrap on") && JSON.parse(app.storage()["diff.preferences.v1"]).wrap === true)
await app.press("Soft Wrap on")
await app.waitUntil(() => app.layout("Soft Wrap off") && JSON.parse(app.storage()["diff.preferences.v1"]).wrap === false)
await app.press("Collapse Unchanged Lines")
await app.waitFor("Show Full File")
await app.screenshot("files.local/shots/merge-collapsed.png")
await app.press("Show Full File")
await app.waitFor("Collapse Unchanged Lines")
await app.press("Ignore left block >> nth=0")
await app.wait(200)
if (!app.texts().includes("2 unresolved")) throw Error("Ignoring only one side resolved the block")
await app.press("Accept right block >> nth=0")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.press("Accept left block >> nth=0")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.waitUntil(()=>!app.layout("Accept left block") && !app.layout("Ignore right block"))
await app.press("Apply result")
if (app.layout("Review diff")) throw Error("Confirm bar should not show Review diff")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
            assert file.read_bytes()==expected,(file.read_bytes(),expected)
            assert subprocess.check_output([GIT,"show",":"+file.name],cwd=repo,env=env)==expected
            assert not git("ls-files","-u")
            continue
        if style=="full":
            expected=b"ZZ"+choose_blocks(raw,["left","left"])
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Maximize")
await app.wait(300)
await app.waitFor("Left context")
await app.waitFor("Right context")
await app.press("Accept left block >> nth=0")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.waitUntil(()=>app.texts().includes("2 / 2"))
await app.press("Accept right block >> nth=0")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.press("Focus result")
await app.waitFor("Compare all panes")
await app.wait(300)
await app.type("Result","ZZ")
await app.waitUntil(()=>app.value("Result").startsWith("ZZ"))
await app.wait(200)
await app.press("Previous conflict")
await app.waitUntil(()=>app.texts().includes("1 / 2"))
await app.press("Next conflict")
await app.waitUntil(()=>app.texts().includes("2 / 2"))
await app.press("Undo block")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.press("Accept left block >> nth=0")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.screenshot("files.local/shots/merge-full.png")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
            assert file.read_bytes()==expected,(file.read_bytes(),expected)
            assert subprocess.check_output([GIT,"show",":"+file.name],cwd=repo,env=env)==expected
            assert not git("ls-files","-u")
            continue
        expected=choose_blocks(raw,["right","left"])
        drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.waitUntil(()=>app.texts().includes("1 / 2"))
await app.press("Maximize")
await app.wait(300)
await app.screenshot("files.local/shots/merge-blocks.png")
await app.setViewport(900,620)
await app.wait(300)
await app.screenshot("files.local/shots/merge-narrow.png")
await app.setViewport(1100,720)
await app.press("Accept right block >> nth=0")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.waitUntil(()=>app.texts().includes("2 / 2"))
await app.press("Undo block")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Redo block")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
// 关窗后取消必须保留当前结果，并且不能把合并草稿作为普通文件保存。
const beforeClose = app.value("Result")
await app.window("main").pressClose()
await app.waitFor("id:draft-guard")
if (app.count("Save all") && app.enabled("Save all")) throw Error("Unsafe merge draft save")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("id:draft-guard") && app.texts().includes("1 unresolved"))
if (!beforeClose || app.value("Result")!==beforeClose) throw Error("Merge draft lost on close")
await app.press("Close diff")
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.press("Accept left block >> nth=0")
await app.waitUntil(()=>app.texts().includes("Ready to apply"))
await app.waitUntil(()=>!app.layout("Accept left block"))
await app.press("Apply result")
await app.press("Cancel")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
        if style=="stash":
            assert git("stash","list")
        assert file.read_bytes()==expected,(style,file.read_bytes(),expected)
        assert subprocess.check_output([GIT,"show",":"+file.name],cwd=repo,env=env)==expected
        assert not git("ls-files","-u")
