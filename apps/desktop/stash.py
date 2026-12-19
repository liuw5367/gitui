"""储藏和还原仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
from pathlib import Path
import os
import subprocess
import tempfile

os.chdir(Path(__file__).resolve().parent)
env = dict(os.environ, GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL="/dev/null",
           GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="Test", GIT_COMMITTER_NAME="Test",
           GIT_AUTHOR_EMAIL="a@example.invalid", GIT_COMMITTER_EMAIL="a@example.invalid")


def git(*args):
    return subprocess.check_output(["/usr/bin/git", *args], cwd=repo, env=env, text=True).strip()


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
    subprocess.run(["/opt/homebrew/bin/nsh","test","--target","macos","App.tsx"],
                   text=True,input=start+actions,env=env,check=True)


with tempfile.TemporaryDirectory(dir="/private/tmp",prefix="gitui-stash-") as folder:
    repo=Path(folder)
    git("init","-qb","main")
    add("base","Seed")
    git("switch","-qc","topic")
    add("incoming","Incoming change")
    git("switch","-q","main")
    file=repo/"base"
    file.write_text("preexisting")
    git("stash","push","-m","user stash")
    old=git("rev-parse","refs/stash")
    file.write_text("staged")
    git("add","base")
    file.write_text("unstaged")
    (repo/"untracked").write_text("untracked")
    def check():
        assert git("show",":base")=="staged" and file.read_text()=="unstaged"
        assert git("rev-parse","refs/stash")==old
        assert (repo/"untracked").read_text()=="untracked"
    drive("""
await app.press("Stash actions")
await app.chooseMenuItem("Stash tracked changes…")
await app.wait(300)
await app.press("Stash")
await app.waitUntil(()=>app.texts().includes("Stash succeeded"))
""","Default Changelist")
    assert git("rev-parse","refs/stash")!=old and file.read_text().startswith("base content")
    drive("""
await app.press("Stash actions")
await app.chooseMenuItem("Pop stash…")
await app.wait(300)
await app.press("Pop stash")
await app.waitUntil(()=>app.texts().includes("Pop stash succeeded"))
""","untracked")
    check()
    drive("""
await app.rightClick("Incoming change")
await app.chooseMenuItem("Cherry-pick…")
await app.wait(300)
await app.press("Auto stash")
await app.press("Cherry-pick")
await app.waitUntil(()=>app.texts().includes("Cherry-pick succeeded"))
""","Default Changelist")
    check()
    assert (repo/"incoming").exists()
    drive("""
await app.press("Branches")
await app.rightClick("topic >> nth=0")
await app.chooseMenuItem("Switch")
await app.wait(300)
await app.press("Auto stash")
await app.press("Switch")
await app.waitUntil(()=>app.texts().includes("Switch succeeded"))
""","Default Changelist")
    assert git("branch","--show-current")=="topic"
    check()
    git("stash","push","-m","prepare conflict")
    git("switch","-qc","conflicting")
    add("base","Incompatible edit")
    git("switch","-q","topic")
    file.write_text("preserve me\n")
    drive("""
await app.press("Branches")
await app.rightClick("conflicting >> nth=0")
await app.chooseMenuItem("Switch")
await app.wait(300)
await app.press("Auto stash")
await app.press("Switch")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Check stash")))
""","Default Changelist")
    assert git("branch","--show-current")=="conflicting"
    assert git("show","refs/stash:base")=="preserve me"
    assert git("ls-files","-u")
    git("restore","--source=HEAD","--staged","--worktree","base")
    drive("""
await app.waitUntil(()=>app.texts().includes("Review stash"))
await app.press("Review stash")
await app.waitUntil(()=>app.texts().includes("Stashes"))
await app.press("Close stashes")
""","untracked")
    assert git("show","refs/stash:base")=="preserve me"
