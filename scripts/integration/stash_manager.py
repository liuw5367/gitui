"""储藏和还原仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
from pathlib import Path
import os
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
env = dict(os.environ, GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL="/dev/null",
           GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="Test", GIT_COMMITTER_NAME="Test",
           GIT_AUTHOR_EMAIL="a@example.invalid", GIT_COMMITTER_EMAIL="a@example.invalid")


def git(*args):
    return subprocess.check_output([GIT, *args], cwd=repo, env=env, text=True).strip()


def add(name, subject):
    (repo/name).write_text(name+" content "+subject.lower()+"\n")
    git("add",name)
    git("commit","-qm",subject)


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


with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-stashes-") as folder:
    repo=Path(folder)
    git("init","-qb","main")
    add("base","Seed")
    file=repo/"base"
    file.write_text("edited")
    git("add","base")
    file.write_text("local")
    extra=repo/"extra.txt"
    extra.write_text("extra")
    menu="""
await app.press("Branches")
await app.rightClick("Stashes · 0")
await app.chooseMenuItem("Save stash")
await app.waitFor("Stash name")
"""
    drive("""
await app.press("Stash changes…")
await app.waitFor("Stash name")
const field = app.layout("Stash name")!
const option = app.layout("Include untracked")!
const save = app.layout("Confirm Save")!
if (option.height >= 24 || option.y - field.y - field.height < 10 || save.y - option.y - option.height < 18)
  throw Error("Stash option spacing: " + JSON.stringify({field, option, save}))
await app.type("Stash name","Example")
await app.press("Include untracked")
await app.press("Confirm Save")
await app.waitUntil(()=>app.texts().includes("Save stash succeeded") && app.texts().includes("Working tree clean"))
await app.wait(500)
await app.press("Stash changes…")
await app.waitUntil(()=>app.texts().includes("No changes to stash"))
if(app.count("Stash name")) throw Error("Unexpected stash dialog")
""","Changes")
    listed = git("stash","list")
    assert not extra.exists() and "On main: Manual · Example" in listed and "GitUI" not in listed, (extra.exists(),listed,git("status","--short"))
    file.write_text("newer")
    git("stash","push","-m","Keep this")
    top=git("rev-parse","refs/stash")
    drive("""
await app.waitUntil(()=>app.texts().includes("stash@{1}"))
await app.press("stash@{1}")
await app.waitUntil(()=>app.texts().includes("extra.txt") && app.texts().includes("Staged") && app.texts().includes("Unstaged"))
if (app.count("Close stashes")) throw Error("History stash opened as a modal")
await app.press("extra.txt")
await app.waitFor("Code diff")
await app.waitUntil(()=>app.texts().includes("extra"))
await app.press("Seed")
await app.waitUntil(()=>app.texts().includes("Changed files") && !app.texts().includes("extra.txt"))
await app.press("Branches")
await app.waitFor("Locate stash 1")
await app.type("Search commits","not a commit")
await app.waitUntil(()=>!app.count("stash@{1}"))
await app.press("Locate stash 1")
await app.waitFor("stash@{1}")
if (app.value("Search commits") || app.count("Close stashes")) throw Error("Stash was not located in History")
await app.rightClick("Locate stash 1")
await app.chooseMenuItem("Drop")
await app.waitFor("Confirm Drop")
await app.press("Cancel")
""")
    assert len(git("stash","list").splitlines())==2
    for action in ["Apply","Pop"]:
        drive(f"""
await app.press("Branches")
await app.waitFor("Locate stash 1")
await app.rightClick("Locate stash 1")
await app.chooseMenuItem("{action}")
await app.waitUntil(()=>app.texts().includes("{action} stash succeeded"))
""")
        assert file.read_text()=="local" and git("show",":base")=="edited" and extra.read_text()=="extra"
        if action=="Apply":
            git("restore","--staged","--worktree","base")
            extra.unlink()
        else:
            git("stash","push","-u","-m","Discard this")
            break
    drive("""
await app.press("Branches")
await app.waitFor("Locate stash 0")
await app.rightClick("Locate stash 0")
await app.chooseMenuItem("Drop")
await app.waitFor("Confirm Drop")
await app.press("Confirm Drop")
await app.waitUntil(()=>app.texts().includes("Drop stash succeeded"))
""")
    assert git("rev-parse","refs/stash")==top and len(git("stash","list").splitlines())==1
