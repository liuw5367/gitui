"""历史改写仅在自动清理的临时仓库里运行，推送仅允许临时目录中的本地裸仓库。"""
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


def add(name, subject):
    (repo/name).write_text(name+" content "+subject.lower()+"\n")
    git("add",name)
    git("commit","-qm",subject)


def drive(actions, ready="id:changes-clean", latest="Seed"):
    start = f"""
await app.setViewport(1100,720)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("{latest}") && app.count("{ready}") > 0)
await app.wait(300)
"""
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],
                   text=True,input=start+actions,env=env,check=True)


def cherry():
    git("switch","-qc","source")
    add("one","First patch")
    add("two","Second patch")
    git("switch","-q","main")
    add("mine","Local only")
    drive("""
await app.press("Second patch")
await app.waitUntil(()=>app.texts().includes("Changed files"))
await app.rightClick("id:history-list >> First patch")
await app.chooseMenuItem("Add to selection")
await app.waitUntil(()=>app.texts().includes("2 commits"))
await app.rightClick("id:history-list >> First patch")
await app.chooseMenuItem("Cherry-Pick")
await app.waitUntil(() => app.texts().includes("Cherry-pick succeeded"))
""")
    assert git("log","-3","--format=%s").splitlines()==["Second patch","First patch","Local only"]
    assert (repo/"one").exists() and (repo/"two").exists()


def conflict():
    git("switch","-qc","other")
    add("base","Conflicting patch")
    git("switch","-q","main")
    add("base","Local update")
    original=git("rev-parse","HEAD")
    for action in ["Abort","Skip"]:
        drive(f"""
await app.rightClick("Conflicting patch")
await app.chooseMenuItem("Cherry-Pick")
await app.waitUntil(() => app.texts().includes("Cherry-pick in progress") && app.texts().includes("1 conflicted file"))
await app.press("{action}")
await app.press("Confirm {action}")
await app.waitUntil(() => app.texts().includes("{action} succeeded"))
""")
        assert git("rev-parse","HEAD")==original
        assert not git("status","--porcelain")


def reword():
    add("first","Early change")
    add("second","Later change")
    for i in range(205):
        git("commit","-q","--allow-empty","-m",f"Later filler {i}")
    old_tree=git("rev-parse","HEAD^{tree}")
    drive("""
await app.type("Search commits","Early change")
await app.waitUntil(()=>app.count("Loaded commits 1–1")>0)
await app.rightClick("id:history-list >> Early change")
await app.chooseMenuItem("Edit Commit Message…")
await app.waitUntil(() => app.value("New commit message")==="Early change")
await app.clear("New commit message")
await app.type("New commit message","中文 $(echo literal) & update")
await app.press("Edit message")
await app.waitUntil(() => app.texts().includes("Edit message succeeded") && app.texts().includes("中文 $(echo literal) & update"))
if (app.value("Search commits")) throw Error("Result was not revealed in the unfiltered history")
""",latest="Later filler 204")
    assert git("show","-s","--format=%B","HEAD~206")=="中文 $(echo literal) & update"
    assert git("show","-s","--format=%B","HEAD~205")=="Later change"
    assert git("rev-parse","HEAD^{tree}")==old_tree


def squash():
    add("first","Early change")
    add("second","Middle change")
    add("third","Last change")
    tree=git("rev-parse","HEAD^{tree}")
    drive("""
await app.press("Last change")
await app.waitUntil(()=>app.texts().includes("Changed files"))
await app.rightClick("id:history-list >> Early change")
await app.chooseMenuItem("Add to selection")
await app.waitUntil(()=>app.texts().includes("2 commits"))
await app.rightClick("id:history-list >> Early change")
await app.chooseMenuItem("Squash Commits…")
await app.waitUntil(() => app.texts().some(t=>t.includes("without gaps")))
await app.press("Cancel")
await app.press("id:history-list >> Early change")
await app.waitUntil(()=>app.texts().includes("Changed files"))
await app.rightClick("id:history-list >> Middle change")
await app.chooseMenuItem("Add to selection")
await app.waitUntil(()=>app.texts().includes("2 commits"))
await app.rightClick("id:history-list >> Middle change")
await app.chooseMenuItem("Squash Commits…")
await app.waitUntil(() => !!app.value("New commit message")?.includes("Middle change"))
await app.clear("New commit message")
await app.type("New commit message","Joined")
await app.press("Squash")
await app.waitUntil(() => app.texts().includes("Squash succeeded") && app.texts().includes("Joined"))
""")
    assert git("rev-parse","HEAD^{tree}")==tree
    assert git("log","--format=%s").splitlines()==["Last change","Joined","Seed"]


def interactive():
    Path("files.local/shots").mkdir(parents=True,exist_ok=True)
    for title in ["Alpha","Beta","Gamma","Delta"]:
        add(title.lower(),title)
    drive("""
await app.rightClick("Alpha")
await app.chooseMenuItem("Interactive Rebase…")
await app.waitUntil(() => app.texts().includes("Replay order · oldest first"))
await app.press("Earlier Beta")
await app.wait(200)
await app.screenshot("files.local/shots/interactive-rebase.png")
await app.press("Action Gamma")
await app.press("fixup")
await app.wait(300)
await app.press("Action Delta")
await app.press("drop")
await app.wait(300)
await app.press("Interactive rebase")
await app.waitUntil(() => app.texts().includes("Interactive rebase succeeded"))
""")
    assert git("log","--format=%s").splitlines()==["Alpha","Beta","Seed"]
    assert (repo/"gamma").exists() and not (repo/"delta").exists()


def undo():
    add("first","Original")
    original=git("rev-parse","HEAD")
    drive("""
await app.rightClick("Seed")
await app.chooseMenuItem("Edit Commit Message…")
await app.waitUntil(() => app.value("New commit message")==="Seed")
await app.clear("New commit message")
await app.type("New commit message","Rewritten root")
await app.press("Edit message")
await app.waitUntil(() => app.texts().includes("Rewritten root"))
await app.rightClick("Original")
await app.chooseMenuItem("Undo Last History Rewrite…")
await app.wait(250)
await app.press("Restore history")
await app.waitUntil(() => app.texts().includes("Restore history succeeded"))
""")
    assert git("rev-parse","HEAD")==original


def merge_pick():
    git("switch","-qc","topic")
    add("topic","Feature addition")
    git("switch","-q","main")
    add("baseline","Baseline")
    git("merge","--no-ff","-qm","Join topic","topic")
    git("switch","-qc","destination","HEAD~2")
    drive("""
await app.rightClick("Join topic")
await app.chooseMenuItem("Cherry-Pick")
await app.wait(250)
await app.press("Choose mainline")
await app.press("Parent 1 · PARENT")
await app.wait(250)
await app.press("Cherry-pick")
await app.waitUntil(() => app.texts().includes("Cherry-pick succeeded"))
""".replace("PARENT",git("rev-parse","main^1")[:8]))
    assert (repo/"topic").exists() and not (repo/"baseline").exists()


def blocked():
    add("tracked","Dirty check")
    (repo/"tracked").write_text("only staged")
    git("add","tracked")
    (repo/"tracked").write_text("unsaved")
    original=git("rev-parse","HEAD")
    drive("""
await app.rightClick("Seed")
await app.chooseMenuItem("Edit Commit Message…")
await app.waitUntil(()=>app.texts().includes("Auto stash"))
await app.press("Auto stash")
await app.waitUntil(() => app.texts().some(t=>t.includes("stash tracked changes")))
""","Changes")
    assert git("rev-parse","HEAD")==original
    assert (repo/"tracked").read_text()=="unsaved"
    drive("""
await app.rightClick("Seed")
await app.chooseMenuItem("Edit Commit Message…")
await app.waitUntil(()=>app.texts().includes("Auto stash"))
await app.clear("New commit message")
await app.type("New commit message","New seed")
await app.press("Edit message")
await app.waitUntil(()=>app.texts().includes("Edit message succeeded"))
""","Changes")
    assert git("log","-1","--format=%s","HEAD^")=="New seed"
    assert not git("stash","list")
    assert (repo/"tracked").read_text()=="unsaved"
    assert git("show",":tracked")=="only staged"
    git("restore","--staged","--worktree","tracked")


def push_parts():
    file=repo/"push.txt"
    lines="".join(str(i)+"\n" for i in range(20))
    file.write_text(lines)
    git("add",file.name)
    git("commit","-qm","Push base")
    remote=repo/".git/test-remote.git"
    env["GIT_ALLOW_PROTOCOL"]="file"
    try:
        git("init","--bare","-q",str(remote))
        git("remote","add","origin",str(remote))
        git("push","-q","-u","origin","main")
        file.write_text("inserted\n"+lines+"last\n")
        drive("""
await app.press("push.txt")
await app.waitFor("Include 1")
await app.press("Include work:push.txt")
await app.press("Include 2")

await app.type("Draft","First part only")
await app.press("Commit options")
await app.chooseMenuItem("Commit and Push")
await app.waitUntil(()=>app.texts().includes("Commit & Push succeeded"))
""","Changes")
        assert git("--git-dir="+str(remote),"rev-parse","main")==git("rev-parse","HEAD")
        assert git("show","HEAD:push.txt")=="inserted\n"+lines.strip()
        assert git("show",":push.txt")==git("show","HEAD:push.txt")
        assert file.read_text()=="inserted\n"+lines+"last\n"
        git("restore",file.name)
    finally:
        env["GIT_ALLOW_PROTOCOL"]=""


def amend_lines():
    f=repo/"lines.txt"
    f.write_text("base\n")
    git("add",f.name)
    git("commit","-qm","Before")
    parent=git("rev-parse","HEAD^")
    f.write_text("first\nsecond\nbase\n")
    drive("""
await app.press("lines.txt")
await app.waitFor("Include 1")
await app.press("Select Changes…")
await app.waitFor("Line 6")
await app.press("Line 6")
await app.press("Include")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 included")))
await app.press("Select Changes…")
await app.waitFor("Line 6")
if(app.accessibility("Line 6")?.checked!=="true")throw Error("Lost partial line")
await app.press("Line 6")
await app.waitFor("Exclude")
await app.press("Cancel")
await app.press("Amend")
await app.waitUntil(()=>app.value("Draft")==="Before")
await app.press("Commit preview")
await app.waitFor("Included diff")
await app.waitUntil(()=>app.texts().includes("Lines") && app.texts().includes("first"))
await app.keyboard.press("Escape")
await app.press("Amend commit")
await app.waitUntil(()=>app.texts().includes("Amend succeeded"))
""","Changes")
    assert git("rev-parse","HEAD^")==parent
    assert git("show","HEAD:lines.txt")=="first\nbase"
    assert git("show",":lines.txt")=="first\nbase"
    assert f.read_text()=="first\nsecond\nbase\n"
    git("add",f.name)
    git("commit","-qm","Remaining")


def commit_parts():
    f=repo/"part.txt"
    other=repo/"other.txt"
    before="".join(str(i)+"\n" for i in range(30))
    f.write_text(before)
    git("add",f.name)
    git("commit","-qm","Before")
    other.write_text("already staged\n")
    git("add",other.name)
    after="inserted\n"+before.replace("28\n","updated\n")
    f.write_text(after)
    hook=repo/".git/hooks/pre-commit"
    hook.write_text("#!/bin/sh\necho rejected >&2\nexit 1\n")
    hook.chmod(0o755)
    git("config","core.hooksPath",str(hook.parent))
    pick="""
await app.press("part.txt")
await app.waitFor("Include 2")
await app.press("Include 2")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 included")))
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("Include · 2")
await app.waitFor("Include entire files")
await app.press("Cancel")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 partial")))
await app.type("Draft","Partial")
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.waitFor("Unstage index:other.txt")
await app.press("Changelists")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 partial")))
if(app.value("Draft")!=="Partial")throw Error("Mode switch lost message")
await app.press("Commit preview")
await app.waitFor("Preview part.txt")
await app.waitFor("Excluded other.txt")
await app.waitFor("Included diff")
await app.waitUntil(()=>app.texts().includes("updated") && app.texts().includes("Hunks"))
await app.screenshot("files.local/shots/commit-review.png")
await app.press("Show in Changes")
await app.waitFor("Include 2")
if(app.value("Draft")!=="Partial")throw Error("Lost draft on return from review")
await app.press("Commit preview")
await app.waitFor("Preview part.txt")
await app.press("Excluded other.txt")
await app.waitUntil(()=>!app.count("Close commit preview"))
await app.press("Commit preview")
await app.waitFor("Preview part.txt")
await app.press("Close commit preview")
await app.press("Commit changes")
"""
    tree=git("write-tree")
    drive(pick+"""
await app.waitUntil(()=>app.count("View errors")===1)
""","Changes")
    assert git("write-tree")==tree and f.read_text()==after and git("show","HEAD:part.txt")==before.strip()
    assert not list((repo/".git").glob("gitui-partial-*"))
    hook.unlink()
    drive(pick+"""
await app.waitUntil(()=>app.texts().includes("Commit succeeded"))
""","Changes")
    assert git("show","HEAD:part.txt")==before.replace("28\n","updated\n").strip()
    assert git("diff","--cached","--name-only")==other.name
    assert git("show",":other.txt")=="already staged" and f.read_text()==after
    assert not list((repo/".git").glob("gitui-partial-*"))
    git("restore",f.name)
    git("commit","-qm","Other")


def independent_commit():
    file=repo/"both.txt"
    add(file.name,"Both sides base")
    base=file.read_text()
    file.write_text("external staged\n")
    git("add",file.name)
    file.write_text("working version\n")
    other=repo/"new.txt"
    other.write_text("new content\n")
    tree=git("write-tree")
    drive("""
await app.waitFor("Include work:both.txt")
if (app.count("Include index:both.txt")) throw Error("External staging leaked into Changelists")
await app.press("both.txt")
await app.waitUntil(()=>app.texts().includes("working version") && !app.texts().includes("external staged"))
await app.press("Include work:both.txt")
await app.type("Draft","Unsafe overlap")
await app.press("Commit changes")
await app.waitUntil(()=>app.count("View errors")===1)
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("overlap externally staged")))
await app.press("OK")
""","Changelists")
    assert git("write-tree")==tree and file.read_text()=="working version\n"
    assert git("show","HEAD:both.txt")==base.strip()
    drive("""
await app.press("Include untracked:new.txt")
await app.type("Draft","Independent new file")
await app.press("Commit changes")
await app.waitUntil(()=>app.texts().includes("Commit succeeded"))
""","Changelists")
    assert git("diff","--cached","--name-only")==file.name
    assert git("show",":both.txt")=="external staged" and file.read_text()=="working version\n"
    assert git("show","HEAD:new.txt")=="new content"
    git("restore","--source=HEAD","--staged","--worktree",file.name)


def dense():
    file=repo/"dense.txt"
    file.write_text("before\n"*90)
    git("add",file.name)
    git("commit","-qm","Dense")
    file.write_text("after\n"*90)
    drive("""
await app.setViewport(760,480)
await app.press("dense.txt")
await app.press("Find in Changes")
await app.type("Find in Changes", "AFTER")
await app.waitUntil(() => app.texts().includes("1 · Matching change blocks"))
await app.press("Next matching change")
await app.press("Close diff search")
await app.waitFor("Include 1")
await app.press("Settings")
await app.press("Diff viewer")
await app.press("On")
await app.waitUntil(() => JSON.parse(app.storage()["diff.preferences.v1"] ?? "{}").ignore === true)
await app.press("Close")
await app.waitFor("Include 1")
await app.press("Include 1")
await app.waitUntil(() => !JSON.parse(app.storage()["diff.preferences.v1"] ?? "{}").ignore)
await app.waitFor("Include 1")
await app.hover("Include 1")
await app.waitFor("Include")
await app.hover("Include")
await app.wait(350)
const code = app.layout("Code diff")!
const bar = app.layout("Change actions")!
if (bar.y + bar.height > code.y || bar.x < code.x) throw Error("Toolbar covers edits or sidebar " + JSON.stringify({code,bar}))
const include = app.layout("Include")!
const more = app.layout("More change actions")!
const close = app.layout("Clear selection")!
if ([include, more, close].some(b => b.width !== b.height || b.width !== close.width))
  throw Error("Change toolbar buttons must be equal squares " + JSON.stringify({include,more,close}))
await app.press("Include")
await app.waitFor("Exclude")
await app.press("Exclude")
await app.waitFor("Include")
await app.press("Clear selection")
""","Changes")
    git("restore",file.name)


def direct_line():
    file=repo/"selected.txt"
    file.write_text("base\n")
    git("add",file.name)
    git("commit","-qm","Line selection")
    file.write_text("first\nbase\nsecond\n")
    drive("""
await app.press("selected.txt")
await app.waitFor("Include 1")
await app.hover("Include 1")
await app.waitFor("More change actions")
await app.press("More change actions")
if (app.menu()?.some(item=>["Include","Exclude","Select additions","Select deletions"].includes(item.label))) throw Error("Redundant More actions")
await app.chooseMenuItem("Copy patch")
await app.waitUntil(()=>!!app.clipboard()?.includes("+first"))
await app.press("Staging")
await app.waitFor("Stage 2")
const firstRow = app.layout("Stage 1")?.y
const secondRow = app.layout("Stage 2")?.y
await app.press("Stage 2")
await app.waitUntil(()=>app.texts().includes("Stage lines succeeded"))
await app.waitFor("Code diff")
if (app.count("Code diff")!==1 || app.count("Staged code diff") || app.count("Unstaged code diff")) throw Error("Expected a single native DiffView")
await app.waitFor("Stage 1")
await app.waitFor("Unstage 2")
if (app.accessibility("Stage 1")?.checked !== "false" || app.accessibility("Unstage 2")?.checked !== "true") throw Error("Incorrect native checkbox states")
if (app.texts().includes("Staged") || app.texts().includes("Unstaged")) throw Error("Unexpected staged sections")
if (app.layout("Stage 1")?.y !== firstRow || app.layout("Unstage 2")?.y !== secondRow) throw Error("Staging moved the diff blocks")
await app.press("Unstage 2")
await app.waitUntil(()=>app.texts().includes("Unstage lines succeeded"))
""","Changes")
    assert git("show",":selected.txt")=="base"
    assert file.read_text()=="first\nbase\nsecond\n"
    git("restore","--staged","--worktree",file.name)


def stash_selection():
    add("keep","Keep")
    keep=repo/"keep"
    keep.write_text("outside")
    base=repo/"base"
    base.write_text("inside")
    git("add","keep")
    drive("""
await app.rightClick("base")
await app.chooseMenuItem("Stash Selected Changes…")
await app.waitFor("Unstage changes outside the selection before stashing.")
await app.press("Cancel")
""","Changes")
    assert not git("stash","list") and git("diff","--cached","--name-only")=="keep"
    git("restore","--staged","keep")
    extra=repo/"new*.txt"
    extra.write_text("wildcard")
    other=repo/"new2.txt"
    other.write_text("unrelated")
    drive("""
await app.rightClick("base")
await app.chooseMenuItem("Move to > New Changelist…")
await app.waitFor("List name")
await app.type("List name","Task")
await app.press("Add")
await app.waitFor("Task")
await app.rightClick("new*.txt")
await app.chooseMenuItem("Move to > Task · 1")
await app.wait(300)
await app.rightClick("Task")
await app.chooseMenuItem("Stash Selected Changes…")
await app.waitFor("Stash name")
await app.type("Stash name","Just task")
await app.press("Include untracked")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Stash Selected Changes… · 2")))
await app.press("Confirm Save")
await app.waitUntil(()=>app.texts().includes("Save stash succeeded"))
""","Changes")
    assert "Manual · Just task" in git("stash","list")
    assert set(git("stash","show","-u","--name-only").splitlines())=={"base","new*.txt"}
    assert git("show","stash:base")=="inside" and git("show","stash^3:new*.txt")=="wildcard"
    assert base.read_text()=="base content seed\n" and not extra.exists()
    assert keep.read_text()=="outside" and other.read_text()=="unrelated"
    assert not git("diff","--cached")
    (repo/"tasks").mkdir()
    add("tasks/a","First task")
    add("tasks/b","Second task")
    (repo/"tasks/a").write_text("staged")
    git("add","tasks/a")
    (repo/"tasks/a").write_text("both")
    (repo/"tasks/b").write_text("unstaged")
    drive("""
await app.press("Include work:keep")
await app.rightClick("tasks")
await app.chooseMenuItem("Stash Selected Changes…")
await app.waitFor("Stash name")
await app.press("Confirm Save")
await app.waitUntil(()=>app.texts().includes("Save stash succeeded"))
await app.waitUntil(()=>!app.count("tasks") && app.texts().some(t=>t.includes("1 included")))
""","Changes")
    assert set(git("stash","show","--name-only").splitlines())=={"tasks/a","tasks/b"}
    assert git("show","stash^2:tasks/a")=="staged"
    assert git("show","stash:tasks/a")=="both"
    assert keep.read_text()=="outside" and other.read_text()=="unrelated"
    git("restore","keep")
    other.unlink()


def list_moves():
    file=repo/"base"
    file.write_text("before\n"+file.read_text())
    drive("""
await app.press("base")
await app.waitFor("Include 1")
await app.hover("Include 1")
await app.waitFor("More change actions")
await app.press("More change actions")
await app.chooseMenuItem("New Changelist…")
await app.waitFor("List name")
await app.type("List name","Feature task")
await app.press("Set Active Changelist")
await app.press("Add")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Feature task ·")))
await app.press("base >> nth=0")
await app.keyboard.press("mod+shift+m")
await app.waitFor("Move Entire File to")
await app.type("Move Entire File to","Changes")
await app.keyboard.press("Enter")
await app.waitFor("Include work:base")
await app.press("Refresh")
await app.waitFor("Feature task")
""","Changes")
    assert file.read_text().startswith("before\n") and not git("diff","--cached")
    git("restore","base")


def hunk_lists():
    Path("files.local/shots").mkdir(parents=True,exist_ok=True)
    file=repo/"part.txt"
    before="".join(str(i)+"\n" for i in range(20))
    file.write_text(before)
    git("add",file.name)
    git("commit","-qm","Twenty lines")
    after="inserted\n"+before.replace("18\n","updated\n")
    file.write_text(after)
    git("branch","other")
    drive("""
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("New Changelist…")
await app.waitFor("List name")
await app.type("List name","Review")
await app.press("Add")
await app.waitFor("Review")
await app.type("Draft","Only first")
await app.press("part.txt")
await app.waitFor("Include 1")
await app.hover("Include 1")
await app.waitFor("More change actions")
await app.press("More change actions")
await app.chooseMenuItem("Move Change to · Review")
await app.press("Refresh")
await app.waitUntil(()=>app.texts().filter(x=>x==="part.txt").length>=3)
await app.wait(500)
await app.press("Switch branch")
await app.waitFor("Find branch")
await app.press("Switch to other")
await app.waitUntil(()=>!app.count("Find branch"))
await app.waitFor("Include work:part.txt")
await app.waitFor("Review")
await app.press("Switch branch")
await app.waitFor("Find branch")
await app.press("Switch to main")
await app.waitUntil(()=>!app.count("Find branch"))
await app.waitUntil(()=>app.texts().filter(x=>x==="part.txt").length>=2 && !app.count("Include work:part.txt"))
await app.rightClick("Review")
await app.chooseMenuItem("Include Only This Changelist · 1")
await app.waitUntil(()=>app.value("Draft")==="Only first")
await app.waitUntil(()=>app.texts().includes("1 included · 1 partial"))
await app.rightClick("Review")
await app.chooseMenuItem("Stash Selected Changes…")
await app.waitFor("Stash entire files")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("Stash name"))
await app.press("Commit changes")
await app.waitUntil(()=>app.texts().includes("Commit succeeded"))
""","Changes")
    assert git("show","HEAD:part.txt").strip()==("inserted\n"+before).strip()
    assert file.read_text()==after and not git("diff","--cached")
    git("restore","part.txt")

def direct():
    Path("files.local/shots").mkdir(parents=True,exist_ok=True)
    file=repo/"part.txt"
    before="".join(str(i)+"\n" for i in range(20))
    file.write_text(before)
    git("add",file.name)
    git("commit","-qm","Twenty lines")
    after="inserted\n"+before.replace("18\n","updated\n")
    file.write_text(after)
    def show(actions):
        drive("""
await app.press("part.txt")
await app.wait(600)
"""+actions,"Changes")
    show("""
await app.keyboard.press("mod+shift+a")
await app.waitFor("Find Action")
await app.type("Find Action","move to changelist")
await app.waitFor("Run Move Current File to Changelist…")
await app.keyboard.press("Enter")
await app.waitFor("Move to Changelist")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Move to Changelist"))
await app.drag("Code diff",{x:12})
await app.keyboard.press("mod+f")
await app.waitFor("Close diff search")
await app.type("Find in Changes", "17")
await app.waitUntil(() => app.texts().includes("1 · Matching change blocks"))
await app.press("Next matching change")
await app.press("Close diff search")
await app.waitUntil(() => app.texts().includes("2 / 2"))
await app.press("Switch to split diff")
await app.waitFor("Switch to unified diff")
await app.waitUntil(() => app.texts().includes("2 / 2"))
await app.press("Switch to unified diff")
await app.waitFor("Switch to split diff")
await app.waitUntil(() => app.texts().includes("2 / 2"))
await app.hover("Include 2")
await app.waitFor("More change actions")
await app.press("Include 2")
await app.press("More change actions")
await app.chooseMenuItem("Copy patch")
await app.waitUntil(()=>!!app.clipboard()?.includes("+updated"))
if (app.clipboard().includes("+inserted")) throw Error("unrelated change")
await app.press("Dismiss")
await app.screenshot("files.local/shots/diff-direct.png")
await app.press("Staging")
await app.waitFor("Stage 2")
await app.press("Stage 2")
await app.waitUntil(()=>app.texts().includes("Stage lines succeeded"))
""")
    assert git("show",":part.txt")==before.replace("18\n","updated\n").strip()
    assert file.read_text()==after
    git("restore","--staged",file.name)
    show("""
await app.press("Switch to split diff")
await app.waitFor("Switch to unified diff")
await app.wait(350)
await app.press("Include 1")
await app.press("Include 2")
await app.screenshot("files.local/shots/diff-checked.png")
await app.press("Staging")
await app.waitFor("Stage 1")
await app.press("Stage 1")
await app.waitFor("Unstage 1")
await app.press("Stage 2")
await app.waitFor("Unstage 2")
await app.waitUntil(()=>app.texts().includes("Stage lines succeeded"))
""")
    assert git("show",":part.txt")==after.strip()
    show("""
await app.press("Staging")
await app.waitFor("Unstage 2")
await app.press("Unstage 2")
await app.waitUntil(()=>app.texts().includes("Unstage lines succeeded"))
""")
    assert git("show",":part.txt")=="inserted\n"+before.strip()
    git("reset","-q","--",file.name)
    show("""
await app.press("Include 2")
await app.press("Discard…")
await app.press("Clear selection")
await app.press("Include 2")
await app.press("Discard…")
await app.press("Discard changes")
await app.waitUntil(()=>app.texts().includes("Discard lines succeeded"))
""")
    assert file.read_text()=="inserted\n"+before
    file.write_text(after)
    show("""
await app.press("Include 2")
await app.press("More change actions")
await app.chooseMenuItem("Open in Editor")
await app.waitFor("Tab part.txt")
await app.waitUntil(()=>(app.value("File contents") ?? "").includes("updated"))
await app.type("File contents","draft51")
await app.keyboard.press("mod+ctrl+[")
await app.waitFor("Code diff")
await app.waitFor("History forward")
await app.press("History forward")
await app.waitFor("Tab part.txt")
await app.waitUntil(()=>(app.value("File contents") ?? "").includes("draft51"))
""")
    assert file.read_text()==after
    show("""
await app.press("Include 2")
await app.press("More change actions")
await app.chooseMenuItem("Open line in editor")
await app.waitFor("File contents")
await app.wait(250)
await app.type("File contents", "CHECK")
await app.wait(200)
await app.press("Save")
await app.waitUntil(()=>app.texts().includes("Saved to working tree"))
await app.press("Close editor")
await app.waitFor("Code diff")
""")
    assert file.read_text()==after.replace("updated\n","CHECKupdated\n")
    git("restore",file.name)


def partial_lines():
    file=repo/"part.txt"
    before="".join(str(i)+"\n" for i in range(20))
    file.write_text(before)
    git("add",file.name)
    git("commit","-qm","Twenty lines")
    after="inserted\n"+before.replace("18\n","updated\n")
    file.write_text(after)
    def select(action,selector,finish=""):
        drive(f"""
if (app.count("Staging")) await app.press("Staging")
await app.press("part.txt")
await app.wait(500)
await app.press("Select Changes…")
await app.waitUntil(() => app.texts().includes("0 lines selected"))
await app.press("{selector}")
await app.press("{action}")
{finish}
await app.waitUntil(() => app.texts().includes("{action} succeeded"))
""","Changes")
    select("Stage lines","Line 6")
    assert git("show",":part.txt")=="inserted\n"+before.strip()
    assert file.read_text()==after
    git("add","part.txt")
    select("Unstage lines","Block 2")
    assert git("show",":part.txt")=="inserted\n"+before.strip()
    assert file.read_text()==after
    git("reset","-q","--","part.txt")
    select("Discard lines","Block 2",'await app.press("Confirm discard")')
    assert file.read_text()=="inserted\n"+before
    assert git("show",":part.txt")==before.strip()
    file.write_text(after)
    select("Stage lines","Line 6")
    drive("""
if (app.count("Staging")) await app.press("Staging")
if (app.count("Include index:part.txt")) throw Error("Staging mode shows a commit checkbox")
await app.type("Draft","Partial commit")
await app.press("Commit changes")
await app.waitUntil(() => app.texts().includes("Commit succeeded"))
""","Changes")
    assert git("show","HEAD:part.txt")=="inserted\n"+before.strip()
    assert file.read_text()==after
    file.write_text("")
    select("Stage lines","Block 1")
    assert git("show",":part.txt")==""
    select("Unstage lines","Block 1")
    assert git("show",":part.txt")=="inserted\n"+before.strip()
    git("restore","part.txt")


def discard_guard():
    # 始终保持 M 状态。分别在确认后改写工作区和索引，两次均须拒绝丢弃。
    (repo/"base").write_text("first\n")
    source = r"""
import {mount,signal,Text} from "nsh";
import {Window} from "nsh/desktop";
import {Git} from "./src/git/executor";
import {changes} from "./src/git/changes";
import {discardSnapshot,changeFiles} from "./src/git/write";
async function probe(){
  const git=new Git("ROOT",undefined,true);
  for(const staged of [false,true]){
    if(staged) await git.run(["add","--","base"]);
    const files=await changes(git);
    const expected=await discardSnapshot(git,files);
    const patch="--- a/base\n+++ b/base\n@@ -1 +1 @@\n"+(staged?"-second\n+third\n":"-first\n+second\n");
    await git.run(staged?["apply","--index"]:["apply"],{input:patch});
    const before=await discardSnapshot(git,files);
    try{
      await changeFiles(git,files,"Discard Changes",undefined,expected);
      throw Error("accepted stale confirmation");
    }catch(error){
      if(!String(error).includes("File contents changed")) throw error;
    }
    if(JSON.stringify(before)!==JSON.stringify(await discardSnapshot(git,files)))throw Error("target was changed");
  }
}
mount(()=>{
 const result=signal("pending");
 probe().then(()=>result.set("ok"),e=>result.set(String(e)));
 return <Window id="main" title="Discard"><Text>{result()}</Text></Window>;
});
"""
    with tempfile.NamedTemporaryFile(mode="w",dir=".",suffix=".tsx") as script:
        script.write(source.replace("ROOT",str(repo)))
        script.flush()
        from scenarios.common import run_preview
        run_preview(Path(script.name).name, """
await app.waitUntil(()=>app.texts().length>0 && !app.texts().includes("pending"))
if(!app.texts().includes("ok"))throw Error(app.texts().join(" "))
""",env=env)
    assert (repo/"base").read_text()=="third\n" and git("show",":base")=="third"
    git("restore","--source=HEAD","--staged","--worktree","--","base")


def rollback_groups():
    file=repo/"rollback.txt"
    add(file.name,"Rollback base")
    base=file.read_text()
    file.write_text("staged body\n")
    git("add",file.name)
    file.write_text("work body\n")
    drive("""
if (app.count("Staging")) await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.rightClick("rollback.txt")
await app.chooseMenuItem("Discard Changes… > Unstaged · 1")
await app.waitUntil(()=>app.count("Discard Changes") > 0 && app.enabled("Discard Changes"))
await app.press("Discard Changes")
await app.waitFor("Undo")
await app.waitFor("Refresh")
await app.press("Undo")
await app.waitUntil(()=>app.texts().includes("Undo succeeded"))
""","Changes")
    assert file.read_text()=="work body\n" and git("show",":rollback.txt")=="staged body"
    drive("""
if (app.count("Staging")) await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.rightClick("rollback.txt")
await app.chooseMenuItem("Discard Changes… > Unstaged · 1")
await app.waitUntil(()=>app.count("Discard Changes") > 0 && app.enabled("Discard Changes"))
await app.press("Discard Changes")
await app.waitUntil(() => app.texts().includes("Discard Changes succeeded"))
""","Changes")
    assert file.read_text()=="staged body\n"
    assert git("show",":rollback.txt")=="staged body"
    drive("""
if (app.count("Staging")) await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.rightClick("rollback.txt")
await app.chooseMenuItem("Discard Changes…")
await app.waitUntil(()=>app.count("Discard Changes") > 0 && app.enabled("Discard Changes"))
await app.press("Discard Changes")
await app.waitUntil(() => app.texts().includes("Discard Changes succeeded"))
""","Changes")
    assert file.read_text()==base
    assert git("diff","--cached","--",file.name)==""
    base="".join(f"line {i}\n" for i in range(30))
    file.write_text(base)
    git("add",file.name)
    git("commit","-qm","Separate rollback edits")
    staged=base.replace("line 1\n","staged\n")
    work=staged.replace("line 25\n","working\n")
    file.write_text(staged)
    git("add",file.name)
    file.write_text(work)
    drive("""
if (app.count("Staging")) await app.press("Staging")
await app.rightClick("rollback.txt")
await app.chooseMenuItem("Discard Changes… > Staged · 1")
await app.waitUntil(()=>app.count("Discard Changes") > 0 && app.enabled("Discard Changes"))
await app.press("Discard Changes")
await app.waitFor("Discard Changes succeeded")
""","Changes")
    assert file.read_text()==base.replace("line 25\n","working\n")
    assert git("diff","--cached","--",file.name)==""
    git("restore",file.name)
    file.write_text(staged)
    git("add",file.name)
    overlapping=staged.replace("staged\n","overlap\n")
    file.write_text(overlapping)
    drive("""
if (app.count("Staging")) await app.press("Staging")
await app.rightClick("rollback.txt")
await app.chooseMenuItem("Discard Changes… > Staged · 1")
await app.waitUntil(()=>app.count("Discard Changes") > 0 && app.enabled("Discard Changes"))
await app.press("Discard Changes")
await app.waitUntil(()=>app.count("View errors")===1)
await app.press("View errors")
await app.waitUntil(() => app.texts().some(t => t.includes("Cannot safely roll back staged changes")))
await app.press("OK")
""","Changes")
    assert file.read_text()==overlapping
    assert git("show",":rollback.txt")==staged.strip()
    git("restore","--source=HEAD","--staged","--worktree",file.name)

def edges():
    file=repo/"示例 🐈.txt"
    middle=b"same\r\n"*15
    before=b"old\r\n"+middle+b"end"
    after=b"new\r\n"+middle+b"changed\r\n"
    file.write_bytes(before)
    git("add",file.name)
    git("commit","-qm","Mixed endings")
    file.write_bytes(after)
    drive("""
await app.press("示例 🐈.txt")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 2")))
await app.press("Staging")
await app.waitFor("Stage 1")
await app.press("Stage 1")
await app.waitUntil(()=>app.texts().includes("Stage lines succeeded"))
""","Changes")
    assert subprocess.check_output([GIT,"show",":"+file.name],cwd=repo,env=env)==b"new\r\n"+middle+b"end"
    assert file.read_bytes()==after
    git("restore","--staged","--worktree","--",file.name)

def revert_reset():
    add("extra","Add extra")
    tip=git("rev-parse","HEAD")
    drive('''
await app.rightClick("Add extra")
await app.chooseMenuItem("Revert Commit")
await app.waitUntil(()=>app.texts().includes("Revert succeeded"))
''')
    assert git("rev-parse","HEAD^")==tip
    assert not (repo/"extra").exists()
    for mode, label in [("soft","Soft: Keep staged and working changes"),
                        ("mixed","Mixed: Unstage changes, keep working files"),
                        ("hard","Hard: Discard staged and working changes")]:
        add("extra","Restore extra")
        extra=repo/"extra"
        confirm='await app.press("Confirm hard reset")' if mode=="hard" else ""
        submit=f'await app.waitFor("Reset {mode}")\n' if mode=="hard" else ""
        press=f'await app.press("Reset {mode}")\n' if mode=="hard" else ""
        drive(f'''
await app.rightClick("Seed")
await app.chooseMenuItem("Reset to This Commit > {label}")
{submit}{confirm}
{press}await app.waitUntil(()=>app.texts().includes("Reset {mode} succeeded"))
''')
        assert git("log","-1","--format=%s")=="Seed"
        assert extra.exists()==(mode!="hard")
        assert bool(git("diff","--cached","--name-only"))==(mode=="soft")
        if extra.exists():
            if mode=="soft": git("reset","-q","--","extra")
            extra.unlink()

def retry_push():
    remote=repo/".git/remote.git"
    env["GIT_ALLOW_PROTOCOL"]="file"
    try:
        git("init","--bare","-q",str(remote))
        git("remote","add","origin",str(remote))
        git("push","-q","-u","origin","main")
        hook=remote/"hooks/pre-receive"
        hook.write_text('#!/bin/sh\nif test ! -e refused; then touch refused; echo rejected >&2; exit 1; fi\n')
        hook.chmod(0o755)
        (repo/"retry").write_text("once\n")
        drive("""
await app.press("Amend")
await app.waitFor("Rewrites a commit seen on origin/main")
await app.press("Amend")
await app.press("Include untracked:retry")

await app.type("Draft","Only once")
await app.press("Commit options")
await app.chooseMenuItem("Commit and Push")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("View commit")
await app.press("View commit")
await app.waitUntil(()=>app.texts().includes("Changed files")&&app.texts().includes("Only once"))
await app.press("View errors")
await app.waitFor("Retry push")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Committed locally")))
await app.waitFor("Refresh")
await app.press("Retry push")
await app.waitUntil(()=>app.texts().includes("Push succeeded"))
""","Changes")
        assert git("rev-list","--count","HEAD")=="2"
        assert git("--git-dir="+str(remote),"rev-parse","main")==git("rev-parse","HEAD")
    finally:
        env["GIT_ALLOW_PROTOCOL"]=""

def reject_message():
    hook=repo/".git/hooks/commit-msg"
    hook.write_text("#!/bin/sh\necho changed >>base\necho bad-message >&2\nexit 1\n")
    hook.chmod(0o755)
    git("config","core.hooksPath",str(hook.parent))
    f=repo/"base"
    before=f.read_text()
    f.write_text("new\n"+before)
    tree=git("write-tree")
    drive("""
await app.press("base")
await app.waitFor("Include 1")
await app.press("Include 1")
await app.type("Draft","Try again")
await app.press("Commit changes")
await app.waitFor("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("0 included")))
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("bad-message")))
await app.waitFor("Review changes")
await app.press("Review changes")
await app.waitFor("Include 1")
await app.waitUntil(()=>app.value("Draft")==="Try again")
""","Changes")
    assert git("write-tree")==tree and git("rev-list","--count","HEAD")=="1"
    assert f.read_text()=="new\n"+before+"changed\n"
    assert not list((repo/".git").glob("gitui-partial-*"))
    git("restore","base")

def stale_review():
    # 用原生预览截图作为进程之间的就绪信号，再模拟其他客户端写入。
    import threading
    import time
    for mode in ["file","branch","index","temp"]:
        f=repo/"base"
        f.write_text("proposed\n")
        sha=git("rev-parse","HEAD")
        signal=Path("files.local/shots")/("commit-guard-"+mode+".png")
        old=signal.stat().st_mtime_ns if signal.exists() else None
        def change():
            for _ in range(500):
                if signal.exists() and signal.stat().st_mtime_ns!=old:
                    break
                time.sleep(.04)
            else:
                return
            if mode=="file":
                f.write_text("external\n")
            elif mode=="branch":
                git("switch","-qc","other")
            elif mode=="index":
                (repo/"external").write_text("staged\n")
                git("add","external")
            else:
                hook=repo/".git/hooks/pre-commit"
                hook.write_text('#!/bin/sh\necho "index aborted" >&2\nexit 1\n')
                hook.chmod(0o755)
        worker=threading.Thread(target=change)
        worker.start()
        message={"file":"Files changed since preview","branch":"HEAD or index changed","index":"HEAD or index changed","temp":"index aborted"}[mode]
        try:
            drive("""
await app.press("Include work:base")
await app.type("Draft","Review")
await app.press("Commit preview")
await app.waitFor("Included diff")
await app.screenshot("SIGNAL")
await app.press("Close commit preview")
await app.wait(700)
REFRESH
await app.press("Commit changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("REASON")))
await app.press("OK")
await app.waitUntil(()=>app.value("Draft")==="Review")
""".replace("SIGNAL",str(signal)).replace("REASON",message).replace("REFRESH",'await app.press("Refresh")\nawait app.waitFor("Refresh")' if mode=="branch" else ""),"Changes")
        finally:
            worker.join()
        assert git("rev-parse","HEAD")==sha and not list((repo/".git").glob("gitui-partial-*"))
        assert f.read_text()==("external\n" if mode=="file" else "proposed\n")
        if mode=="branch":
            git("switch","-q","main")
        if mode=="index":
            assert git("show",":external")=="staged"
            git("restore","--staged","external")
            (repo/"external").unlink()
        git("restore","base")

def preview_tree():
    # 首次提交使用空树。下一次包含重命名、删除、新文件与二进制内容。
    (repo/"a").write_text("rename me\n")
    (repo/"b").write_text("remove me\n")
    drive("""
await app.press("Include untracked:a")
await app.press("Include untracked:b")
await app.press("Commit preview")
await app.waitFor("Preview a")
await app.waitFor("Preview b")
await app.press("Next File")
await app.waitUntil(()=>app.texts().includes("remove me"))
if(app.enabled("Next File")) throw Error("Preview navigation wrapped at end")
await app.press("Previous File")
await app.waitUntil(()=>app.texts().includes("rename me"))
await app.waitFor("Included diff")
await app.setViewport(760,480)
await app.waitFor("Next Change")
await app.press("Next Change")
await app.press("Previous Change")
await app.press("Find in Changes")
await app.type("Find in Changes","rename")
await app.waitUntil(()=>app.texts().includes("1 · Matching change blocks"))
await app.press("Next matching change")
await app.press("Close diff search")
await app.press("Switch to split diff")
await app.waitFor("Switch to unified diff")
await app.press("Switch to unified diff")
const wrap = app.count("Soft Wrap on")>0
await app.press(wrap?"Soft Wrap on":"Soft Wrap off")
await app.waitFor(wrap?"Soft Wrap off":"Soft Wrap on")
await app.press("Show Full File")
await app.waitFor("Collapse Unchanged Lines")
await app.press("Collapse Unchanged Lines")
await app.waitFor("Show Full File")
await app.press("Preview b")
await app.waitUntil(()=>app.texts().includes("remove me"))
await app.screenshot("files.local/shots/preview-tools.png")
await app.press("Close commit preview")
await app.type("Draft","Seed")
await app.press("Commit changes")
await app.waitFor("Commit succeeded")
""","Changelists","Changes")
    assert git("rev-list","--count","HEAD")=="1"
    git("mv","a","renamed")
    (repo/"b").unlink()
    (repo/"logo.bin").write_bytes(bytes(range(256)))
    (repo/"new").write_text("new file\n")
    drive("""
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("Include · 2")
await app.waitFor("2 included")
await app.press("Include untracked:logo.bin")
await app.waitFor("3 included")
await app.press("Include untracked:new")
await app.waitFor("4 included")
await app.press("Commit preview")
await app.waitFor("Preview renamed")
await app.waitFor("Preview b")
await app.press("Preview logo.bin")
await app.waitFor("Binary file · Commit Preview · 256 B")
await app.press("Preview new")
await app.waitFor("Included diff")
await app.waitUntil(()=>app.texts().includes("new file"))
await app.press("Close commit preview")
await app.type("Draft","Mixed")
await app.press("Commit changes")
await app.waitFor("Commit succeeded")
""","Changes")
    assert git("ls-tree","--name-only","HEAD").splitlines()==["logo.bin","new","renamed"]
    assert git("show","HEAD:renamed")=="rename me"
    assert git("write-tree")==git("rev-parse","HEAD^{tree}")
    assert not list((repo/".git").glob("gitui-partial-*"))

def temp_failure():
    # 未跟踪文件只在临时索引 add 时触发 clean 过滤器，失败后需原样保留文件和外部暂存。
    f=repo/"filtered"
    f.write_text("cannot stage\n")
    (repo/"base").write_text("other staged\n")
    git("add","base")
    tree=git("write-tree")
    (repo/".git/info/attributes").write_text("filtered filter=reject\n")
    git("config","filter.reject.clean","false")
    git("config","filter.reject.required","true")
    drive("""
await app.press("Include untracked:filtered")
await app.type("Draft","Keep this draft")
await app.press("Commit changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("clean filter") && t.includes("filtered")))
await app.press("OK")
await app.waitUntil(()=>app.value("Draft")==="Keep this draft" && app.texts().includes("1 included"))
""","Changes")
    assert f.read_text()=="cannot stage\n"
    assert git("write-tree")==tree and git("rev-list","--count","HEAD")=="1"
    assert not list((repo/".git").glob("gitui-partial-*"))
    git("restore","--source=HEAD","--staged","--worktree","base")
    f.unlink()

def message_template():
    path=repo/".git"/"模板 file"
    path.write_text("Title\n\n; comment\nBody\n")
    git("config","commit.template",".git/模板 file")
    git("config","core.commentChar",";")
    drive("""
await app.type("Draft","Original")
await app.press("Recent messages")
if(app.menu()?.some(i=>["Search messages…","Insert commit template","Restore draft"].includes(i.label))) throw Error("Unexpected recent message action")
await app.chooseMenuItem("Seed")
await app.waitUntil(()=>app.value("Draft")==="Seed")
await app.type("Draft","Original")
await app.press("Amend")
await app.waitUntil(()=>app.value("Draft")==="Seed")
await app.press("Amend")
await app.waitUntil(()=>app.value("Draft")==="Original")
""")
    assert git("rev-list","--count","HEAD")=="1"

def mode_guard():
    f=repo/"base"
    original=f.read_text()
    f.write_text("first\nsecond\n"+original)
    drive("""
await app.press("base")
await app.waitFor("Include 1")
await app.press("Select Changes…")
await app.waitFor("Line 6")
await app.press("Line 6")
await app.press("Include")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 partial")))
await app.press("Staging")
await app.waitFor("Stage work:base")
await app.press("Stage work:base")
await app.waitFor("Unstage index:base")
await app.press("Changelists")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("Review changes")
await app.press("Review changes")
await app.waitUntil(()=>app.texts().some(t=>t.includes("0 included")))
await app.waitFor("Include 1")
if(app.accessibility("Include 1")?.checked!=="false")throw Error("Stale range restored")
""","Changes")
    assert git("show",":base")==f.read_text().strip()
    assert git("show","HEAD:base")==original.strip()
    git("restore","--staged","--worktree","base")

def workspace_cycles():
    # 连续切换时核对勾选、预览源和草稿，最后用真实索引和 HEAD 检查只读性。
    f=repo/"base"
    f.write_text("first\nsecond\n"+f.read_text())
    index=repo/".git/index"
    before=index.read_bytes()
    from scenarios.common import run_steps
    run_steps("""
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Include work:base")
await app.type("Draft","Keep across cycles")
await app.press("base")
await app.waitFor("Include 1")
await app.press("Select Changes…")
await app.waitFor("Line 6")
await app.press("Line 6")
await app.press("Include")
for(let i=0;i<20;i++){
  await app.waitUntil(()=>app.texts().some(t=>t.includes("1 partial")))
  await app.press("Commit preview")
  await app.waitFor("Preview base")
  await app.waitUntil(()=>app.texts().includes("first")&&app.texts().includes("Lines"))
  await app.press("Show in Changes")
  await app.waitFor("Include 1")
  await app.press("Staging")
  await app.waitFor("Stage work:base")
  await app.waitFor("Refresh")
  await app.press("Changelists")
  await app.waitFor("Include work:base")
  await app.waitUntil(()=>app.texts().some(t=>t.includes("1 partial")))
  if(app.value("Draft")!=="Keep across cycles")throw Error("Lost draft at "+i)
}
""".replace("ROOT",str(repo)),env=env)
    assert index.read_bytes()==before and git("rev-list","--count","HEAD")=="1"
    assert f.read_text().startswith("first\nsecond\n")
    git("restore","base")

def preview_adjust():
    (repo/"base").write_text("first\nsecond\n")
    index=repo/".git/index"
    before=index.read_bytes()
    drive("""
await app.press("Include work:base")
await app.press("Commit preview")
await app.waitFor("Remove from preview base")
await app.press("Remove from preview base")
await app.press("Add to preview base")
await app.waitFor("Select lines base")
await app.press("Select lines base")
await app.waitFor("Line 6")
await app.press("Line 6")
await app.press("Update preview")
await app.waitUntil(()=>app.texts().includes("Lines"))
await app.type("Preview message","Keep draft")
await app.press("Close commit preview")
await app.waitUntil(()=>app.value("Draft")==="Keep draft")
""",ready="Include work:base")
    assert index.read_bytes()==before
    git("restore","base")

for case in [preview_adjust,workspace_cycles,mode_guard,message_template,temp_failure,preview_tree,stale_review,retry_push,reject_message,independent_commit,discard_guard,rollback_groups,revert_reset,edges,cherry,conflict,reword,squash,interactive,undo,merge_pick,blocked,partial_lines,stash_selection,list_moves,hunk_lists,commit_parts,amend_lines,push_parts,dense,direct,direct_line]:
    if len(sys.argv)>1 and case.__name__ not in sys.argv[1:]:
        continue
    with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-history-") as folder:
        repo=Path(folder)
        git("init","-qb","main")
        if case!=preview_tree:
            add("base","Seed")
        case()
        assert not git("status","--porcelain")
