"""逐块解决冲突仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

os.chdir(Path(__file__).resolve().parents[2])
env = dict(os.environ, GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL="/dev/null",
           GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="Test", GIT_COMMITTER_NAME="Test",
           GIT_AUTHOR_EMAIL="a@example.invalid", GIT_COMMITTER_EMAIL="a@example.invalid")


def git(*args):
    return subprocess.check_output(["/usr/bin/git", *args], cwd=repo, env=env, text=True).strip()


def drive(actions, ready="Working tree clean"):
    start = f"""
await app.setViewport(1100,720)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Seed") && app.texts().includes("{ready}"))
await app.wait(300)
"""
    subprocess.run(["/opt/homebrew/bin/nsh","test","--target","macos","tests/DesktopPreview.tsx"],
                   text=True,input=start+actions,env=env,check=True)

for style in sys.argv[1:] or ["merge","diff3","zdiff3","rebase","cherry-pick","stash","auto","auto-diff3","inline","full"]:
    with tempfile.TemporaryDirectory(dir="/private/tmp",prefix="gitui-blocks-") as folder:
        repo=Path(folder)
        git("init","-qb","main")
        git("config","merge.conflictStyle","diff3" if style=="auto-diff3" else style if style in ["diff3","zdiff3"] else "merge")
        file=repo/"例 test.txt"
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
            assert subprocess.run(["/usr/bin/git","merge","topic"],cwd=repo,env=env).returncode==1
            original=file.read_bytes()
            Path("files.local/shots").mkdir(parents=True,exist_ok=True)
            review="""
await app.press("Review conflicts")
await app.waitFor("Resolve blocks")
await app.press("Resolve blocks")
await app.waitUntil(()=>app.texts().includes("Auto merged"))
await app.waitUntil(()=>app.texts().includes("0 unresolved"))
"""
            drive(review+"""
await app.press("Maximize")
await app.wait(400)
await app.screenshot("files.local/shots/merge-auto.png")
await app.press("Reset block")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.press("Auto merge")
await app.waitUntil(()=>app.texts().includes("0 unresolved"))
""","Conflicts")
            assert file.read_bytes()==original and git("ls-files","-u")
            drive(review+"""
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
        assert subprocess.run(["/usr/bin/git",*args],cwd=repo,env=env).returncode==1
        file.write_bytes(file.read_bytes().replace(b"prefix",b"manual"))
        Path("files.local/shots").mkdir(parents=True,exist_ok=True)
        if style=="inline":
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("Resolve blocks"))
await app.press("Resolve blocks")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Maximize")
await app.wait(300)
await app.screenshot("files.local/shots/merge-inline.png")
await app.press("Ignore left block")
await app.waitUntil(()=>app.texts().includes("Left ignored · Right pending"))
await app.press("Accept right block")
await app.waitUntil(()=>app.texts().includes("1 resolved"))
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("2 / 2 · L")))
await app.press("Conflict list")
await app.waitFor("Select a conflict block to jump to")
await app.press("Block 1")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("1 / 2 · L")))
await app.press("Previous unresolved")
await app.press("Conflict list")
await app.press("Block 2")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("2 / 2 · L")))
await app.press("Accept left block")
await app.waitUntil(()=>app.texts().includes("Left accepted · Right pending"))
await app.press("Ignore right block")
await app.waitUntil(()=>app.texts().includes("0 unresolved"))
await app.press("Apply result")
await app.press("Review diff")
await app.waitFor("Review final result")
await app.waitFor("Unresolved: 0 · Manual edits: 0 · Auto merged: 0")
await app.press("Cancel >> nth=1")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
            expected=content("topic one","main two").replace(b"prefix",b"manual")
            assert file.read_bytes()==expected
            assert subprocess.check_output(["/usr/bin/git","show",":"+file.name],cwd=repo,env=env)==expected
            assert not git("ls-files","-u")
            continue
        if style=="full":
            drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("Resolve blocks"))
await app.press("Resolve blocks")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Maximize")
await app.wait(300)
await app.press("Full result")
await app.waitFor("Left context")
await app.wait(300)
await app.press("Accept left in result")
await app.press("Next conflict")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("2 / 2 · L")))
await app.press("Accept right in result")
await app.waitUntil(()=>app.texts().includes("0 unresolved"))
await app.press("Focus result")
await app.waitFor("Compare all panes")
await app.wait(300)
await app.type("Full result","ZZ")
await app.waitUntil(()=>app.value("Full result").startsWith("ZZ"))
await app.wait(200)
await app.press("Previous conflict")
await app.press("Next conflict")
await app.press("Take Left")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
            expected=b"ZZ"+content("main one","main two").replace(b"prefix",b"manual")
            assert file.read_bytes()==expected,(file.read_bytes(),expected)
            assert subprocess.check_output(["/usr/bin/git","show",":"+file.name],cwd=repo,env=env)==expected
            assert not git("ls-files","-u")
            continue
        drive("""
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("Resolve blocks"))
await app.press("Resolve blocks")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Maximize")
await app.wait(300)
await app.screenshot("files.local/shots/merge-blocks.png")
await app.setViewport(900,620)
await app.wait(300)
await app.screenshot("files.local/shots/merge-narrow.png")
await app.press("Take Left")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("2 / 2 · L")))
await app.press("Previous conflict")
await app.press("Last changed block")
await app.press("Undo block")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Redo block")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.press("Reset block")
await app.waitUntil(()=>app.texts().includes("2 unresolved"))
await app.press("Take Both")
await app.press("Close diff")
await app.press("Review conflicts")
await app.waitUntil(()=>app.texts().includes("Resolve blocks"))
await app.press("Resolve blocks")
await app.waitUntil(()=>app.texts().includes("1 unresolved"))
await app.press("Next unresolved")
await app.press("Take Right")
await app.clear("Result")
await app.type("Result","edited block")
await app.waitUntil(()=>app.texts().includes("edited block"))
await app.press("Reset block")
await app.press("Take Right")
await app.waitUntil(()=>app.texts().includes("0 unresolved"))
await app.press("Previous conflict")
await app.press("Full result")
await app.waitFor("Left context")
await app.waitFor("Right context")
await app.press("Focus result")
await app.waitFor("Compare all panes")
await app.press("Compare all panes")
await app.waitFor("Right context")
await app.wait(300)
await app.screenshot("files.local/shots/merge-full.png")
await app.press("Next conflict")
await app.press("Previous conflict")
await app.press("Apply result")
await app.press("Cancel")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("Apply result succeeded"))
""","Conflicts")
        expected=content("main one\ntopic one","topic two").replace(b"prefix",b"manual")
        if style=="rebase":
            expected=content("topic one\nmain one","main two").replace(b"prefix",b"manual")
        if style=="stash":
            assert git("stash","list")
        assert file.read_bytes()==expected
        assert subprocess.check_output(["/usr/bin/git","show",":"+file.name],cwd=repo,env=env)==expected
        assert not git("ls-files","-u")
