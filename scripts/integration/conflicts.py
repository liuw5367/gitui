"""历史改写仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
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

for case in sys.argv[1:] or ["merge","rebase","binary","delete","manual","orphan","cherry-pick","revert","advance"]:
    print(case,flush=True)
    if case=="advance":
        with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-resolution-") as folder:
            repo=Path(folder)
            git("init","-qb","main")
            for name in ["a.txt","b.txt","c.txt","d.txt"]:
                (repo/name).write_text("base\n")
            git("add",".")
            git("commit","-qm","Seed")
            git("switch","-qc","topic")
            for name in ["a.txt","b.txt","c.txt","d.txt"]:
                (repo/name).write_text("topic\n")
            git("commit","-qam","Topic edit")
            git("switch","-q","main")
            for name in ["a.txt","b.txt","c.txt","d.txt"]:
                (repo/name).write_text("main\n")
            git("commit","-qam","Main edit")
            assert subprocess.run([GIT,"merge","topic"],cwd=repo,env=env).returncode==1
            (repo/"c.txt").write_text("external\n")
            drive("""
await app.press("Analyze conflicts")
await app.waitUntil(()=>app.texts().includes("4 / 4 · Review before applying") && app.texts().includes("Auto-mergeable 0 · Manual review 1"))
await app.type("Analyze conflicts","a.txt")
await app.keyboard.press("Enter")
await app.waitUntil(()=>app.texts().includes("a.txt") && app.texts().includes("1 unresolved"))
await app.waitFor("Next conflicted file")
if(app.count("Review conflicts")||app.count("Commit changes"))throw Error("Duplicate conflict or disabled commit action")
await app.press("Whole file")
await app.chooseMenuItem("Accept left file")
await app.waitUntil(()=>app.texts().includes("Confirm accept left"))
await app.press("Confirm accept left")
await app.waitUntil(()=>app.texts().includes("b.txt") && app.texts().includes("1 unresolved"))
await app.waitFor("1 / 4 files resolved")
await app.press("Whole file")
await app.chooseMenuItem("Accept right file")
await app.waitUntil(()=>app.texts().includes("Confirm accept right"))
await app.press("Confirm accept right")
await app.waitUntil(()=>app.value("Working copy")==="external\\n")
await app.press("Mark resolved")
await app.press("Confirm Mark resolved")
await app.waitUntil(()=>app.texts().includes("1 unresolved") && app.texts().includes("1 conflicted file"))
await app.press("Accept right block")
await app.waitFor("Ready to apply")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitFor("Ready to continue")
""","Conflicts")
            assert (repo/"a.txt").read_text()=="main\n", (repo/"a.txt").read_text()
            assert (repo/"b.txt").read_text()=="topic\n", (repo/"b.txt").read_text()
            assert git("show",":c.txt")=="external"
            assert git("show",":d.txt")=="topic"
            assert git("rev-parse","MERGE_HEAD")==git("rev-parse","topic")
            assert not git("ls-files","-u")
        continue
    with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-resolution-") as folder:
        repo=Path(folder)
        git("init","-qb","main")
        file=repo/"例 test.txt"
        prefix=b"\x00" if case=="binary" else b""
        file.write_bytes(prefix+b"base\n")
        git("add",".")
        git("commit","-qm","Seed")
        git("switch","-qc","topic")
        if case=="delete":
            file.unlink()
        else:
            file.write_bytes(prefix+b"topic\n")
        git("commit","-qam","Topic edit")
        git("switch","-q","main")
        file.write_bytes(prefix+b"main\n")
        git("commit","-qam","Main edit")
        if case=="revert":
            git("checkout","-q","topic")
            file.write_text("later\n")
            git("commit","-qam","Later")
            assert subprocess.run([GIT,"revert","--no-edit","HEAD^"],cwd=repo,env=env).returncode==1
        command=case if case in ["rebase","cherry-pick"] else "merge"
        if case!="revert": assert subprocess.run([GIT,command,"topic"],cwd=repo,env=env).returncode==1
        if case=="orphan":
            git("merge","--quit")
        if case in ["manual","orphan"]:
            file.write_text("edited\n")
        if case in ["manual","orphan"]:
            accept_cmd="Mark resolved"
            confirm_cmd="Confirm Mark resolved"
        else:
            left = case=="rebase"
            accept_cmd="Accept left file" if left else ("Accept Incoming" if case=="binary" else "Accept right file")
            confirm_cmd="Confirm accept left" if left else "Confirm accept right"
        accept='await app.press("Whole file")\nawait app.chooseMenuItem("'+accept_cmd+'")' if case in ["merge","rebase","cherry-pick","revert"] else 'await app.press("'+("Keep Deleted" if case=="delete" else accept_cmd)+'")'
        check={"manual":"Working result","orphan":"Working result","binary":"Binary file","delete":"Deleted","rebase":"Rebase base"}.get(case,"Yours")
        readable_view = """if (!app.layout("Conflict file diff")) throw Error("Text conflict must render with DiffView")
if (!app.layout("Previous Change") || !app.layout("Next Change") || !app.layout("1 / 1")) throw Error("Whole file diff is missing change navigation")
if (!app.layout("Soft Wrap off") || !app.layout("Collapse Unchanged Lines")) throw Error("Whole file diff is missing wrap or full text toggle")
if (app.layout("Local") || app.layout("Show File History")) throw Error("Conflict title bar should not show Local or File history")
const layout = app.layout("Switch to split diff") ? "Switch to split diff" : "Switch to unified diff"
await app.press(layout)
await app.waitUntil(()=>!!app.layout(layout === "Switch to split diff" ? "Switch to unified diff" : "Switch to split diff"))
await app.press("Soft Wrap off")
await app.waitUntil(()=>!!app.layout("Soft Wrap on"))
await app.press("Soft Wrap on")
await app.waitUntil(()=>!!app.layout("Soft Wrap off"))
await app.press("Collapse Unchanged Lines")
await app.waitFor("Show Full File")
await app.press("Show Full File")
await app.waitFor("Collapse Unchanged Lines")
""" if case=="delete" else ""
        if case in ["manual","orphan"]:
            readable_view="""
await app.waitUntil(()=>app.value("Working copy")==="edited\\n")
await app.press("Conflict comparison")
await app.press("Right vs working")
await app.waitFor("Conflict file diff")
"""
        drive(f"""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("{check}")))
{readable_view}{accept}
await app.waitFor("Cancel")
await app.press("Cancel")
{accept}
await app.waitFor("{confirm_cmd}")
await app.press("{confirm_cmd}")
await app.waitUntil(()=>app.texts().some(t=>t.includes("succeeded")))
""","Conflicts")
        assert not git("ls-files","-u")
        if case=="delete":
            assert not file.exists() and not git("ls-files")
        else:
            expected=b"edited\n" if case in ["manual","orphan"] else b"base\n" if case=="revert" else prefix+b"topic\n"
            assert file.read_bytes()==expected
            assert subprocess.check_output([GIT,"show",":"+file.name],cwd=repo,env=env)==expected
        if case in ["merge", "rebase", "cherry-pick", "revert"]:
            # 在解决并暂存后完全重开，恢复入口必须来自磁盘上的 Git 操作状态。
            kind = case.capitalize()
            drive("""
await app.waitFor("Ready to continue")
await app.press("Continue")
await app.waitFor("Continue succeeded")
""", kind + " in progress")
            assert not git("status", "--porcelain")
            assert git("branch", "--show-current") == ("topic" if case == "revert" else "main")
            assert subprocess.check_output([GIT, "show", "HEAD:" + file.name], cwd=repo, env=env) == expected
            for name in ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"):
                assert not (repo / ".git" / name).exists(), name
