"""文件右键菜单：包含、暂存区操作、删除、回滚、忽略与暂存切换。"""
from .common import Fixture, run_steps

FIRST = """
await app.setViewport(1140,740)
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitFor("Changes")
if (app.count("Toggle statistics")) throw Error("Statistics toggle should be hidden")
await app.rightClick("Changes >> nth=1")
await app.waitUntil(()=>app.menu()?.some(item=>item.label==="Discard Changes…"))
if (app.menu()?.some(item=>/^(Stage|Unstage) · /.test(item.label))) throw Error("Staging action in Changelists mode")
await app.chooseMenuItem("Include · 2")
await app.waitUntil(()=>app.texts().some(t=>t.includes("2 included")))
await app.press("Staging")
await app.waitFor("Git Staging Area")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("Stage work:src/shell/App.tsx")
if (app.count("src/shell/App.tsx") !== 1) throw Error("Expected a single row for both sides")
await app.rightClick("src/shell/App.tsx")
await app.waitUntil(()=>!!app.menu()?.some(item=>item.label==="Unstage · 1") && !!app.menu()?.some(item=>item.label.startsWith("Discard Changes…")))
if (app.menu()?.some(item=>item.label==="Move to" || item.label.startsWith("Include") || item.label.startsWith("Exclude"))) throw Error("Changelist action in staging mode")
await app.closeMenu()
await app.wait(300)
await app.rightClick("src/shell/App.tsx")
await app.waitUntil(()=>!!app.menu()?.some(item=>item.label.startsWith("Stage · ")))
await app.closeMenu()
await app.wait(300)
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.rightClick("new-file.txt")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Delete Untracked Files…")
await app.waitFor("Delete files")
await app.press("Cancel")
await app.waitFor("new-file.txt")
await app.rightClick("new-file.txt")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Delete Untracked Files…")
await app.waitFor("Delete files")
await app.press("Delete files")
await app.waitUntil(()=>app.texts().includes("Delete succeeded") && !app.texts().includes("new-file.txt"))
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.rightClick("src/shell/App.tsx")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Discard Changes… > Unstaged · 1")
await app.waitFor("Discard Changes")
await app.press("Discard Changes")
await app.waitUntil(()=>app.texts().includes("Discard Changes succeeded"))
"""

SECOND = """
await app.setViewport(1140,740)
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitFor("Changes")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitUntil(()=>app.texts().includes("+3"))
await app.rightClick("scratch")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Add to .gitignore")
await app.waitFor("/scratch/")
await app.press("Ignore")
await app.waitFor("Ignore succeeded")
await app.press("Staging")
await app.waitFor("Git Staging Area")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("Unstage index:src/shell/App.tsx")
await app.press("Unstage index:src/shell/App.tsx")
await app.waitFor("Unstage succeeded")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("Stage work:src/shell/App.tsx")
await app.press("Stage work:src/shell/App.tsx")
await app.waitFor("Stage succeeded")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("Unstage index:src/shell/App.tsx")
"""


def run(shots=False):
    with Fixture() as f:
        run_steps(FIRST.replace("REPO", str(f.repo)), env=f.env)
        assert not (f.repo / "new-file.txt").exists()
        assert (f.repo / "src/shell/Panel.tsx").exists()
        assert f.git("show", ":src/shell/App.tsx", text=False) == f.file.read_bytes() == b"const value = 2;\n"
        scratch = f.repo / "scratch"
        scratch.mkdir()
        (scratch / "note.txt").write_text("one\ntwo\nthree\n")
        run_steps(SECOND.replace("REPO", str(f.repo)), env=f.env)
        assert (f.repo / ".gitignore").read_text() == "/scratch/\n"
        assert f.git("show", ":src/shell/App.tsx", text=False) == f.file.read_bytes() == b"const value = 2;\n"


def lists(shots=False):
    with Fixture() as f:
        tree=f.git_strip("write-tree")
        before=f.git("status","--porcelain")
        run_steps("""
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitFor("Untracked Files")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("new-file.txt")
await app.drag("new-file.txt","Changes >> nth=1")
await app.waitUntil(()=>app.layout("new-file.txt").y < app.layout("Untracked Files").y)
await app.drag("src/shell >> nth=1","Changes >> nth=1")
await app.waitUntil(()=>!app.count("Untracked Files"))
await app.press("Refresh")
await app.waitFor("new-file.txt")
await app.waitFor("src/shell/Panel.tsx")
if(app.count("Untracked Files")) throw Error("Lost untracked assignment")
await app.rightClick("src/shell")
await app.chooseMenuItem("Move to > Untracked Files · 1")
await app.waitFor("Untracked Files")
await app.rightClick("new-file.txt")
await app.chooseMenuItem("Move to > Untracked Files · 1")
await app.waitUntil(()=>app.layout("new-file.txt").y > app.layout("Untracked Files").y)
await app.press("Refresh")
await app.waitFor("Untracked Files")
if (app.layout("src/shell/App.tsx").y > app.layout("Untracked Files").y) throw Error("Moved tracked file")
""".replace("REPO",str(f.repo)),env=f.env)
        assert f.git("status","--porcelain")==before
        run_steps("""
await app.setViewport(780,540)
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitFor("Draft")
await app.type("Draft","Main draft")
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("Move to > New Changelist…")
await app.waitFor("List name")
await app.type("List name","Review")
await app.press("Add")
await app.waitFor("Review")
await app.rightClick("Review")
await app.waitUntil(()=>app.menu()?.some(i=>i.label==="Include · 2"))
await app.chooseMenuItem("Set Active Changelist")
await app.waitUntil(()=>app.value("Draft")==="")
await app.type("Draft","Other draft")
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("Set Active Changelist")
await app.waitUntil(()=>app.value("Draft")==="Main draft")
await app.press("Refresh")
await app.waitFor("Refresh")
await app.waitFor("Review")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("src/shell/App.tsx")
await app.rightClick("src/shell/App.tsx")
await app.waitUntil(()=>["Show File History","Open in Editor","Open with default app","Annotate with Git Blame"].every(label=>app.menu()?.some(i=>i.label===label)))
await app.chooseMenuItem("Annotate with Git Blame")
await app.waitFor("Close versions")
await app.press("Close versions")
await app.rightClick("Review")
await app.chooseMenuItem("Set Active Changelist")
await app.waitUntil(()=>app.value("Draft")==="Other draft")
await app.waitFor("11/72")
for (const [item,result] of [["feat:","feat: Other draft"],["fix:","fix: Other draft"],["Remove prefix","Other draft"]]) {
  await app.press("Insert commit prefix")
  await app.chooseMenuItem(item)
  await app.waitUntil(()=>app.value("Draft")===result)
}
await app.press("Recent messages")
await app.chooseMenuItem("Update workspace")
await app.waitUntil(()=>app.value("Draft")==="Update workspace")
await app.press("Recent messages")
await app.chooseMenuItem("Restore draft")
await app.waitUntil(()=>app.value("Draft")==="Other draft")
await app.press("Amend")
await app.waitUntil(()=>app.value("Draft")==="Update workspace")
await app.press("Amend")
await app.waitUntil(()=>app.value("Draft")==="Other draft")
await app.screenshot("files.local/shots/changes-lists.png")
await app.press("Amend")
await app.waitUntil(()=>app.value("Draft")==="Update workspace")
await app.press("Branches")
await app.press("Changes")
await app.waitUntil(()=>app.value("Draft")==="Other draft")
await app.clear("Draft")
await app.type("Draft","x".repeat(73))
await app.waitFor("73/72")
await app.keyboard.press("Enter")
await app.type("Draft","Body")
await app.waitFor("73/72")
""".replace("REPO",str(f.repo)),env=f.env)
        assert f.git_strip("write-tree")==tree


def history_patch(shots=False):
    with Fixture() as f:
        f.git("restore","--staged","--worktree","src/shell/App.tsx")
        f.git("add","logo.bin")
        start="""
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitFor("Draft")
await app.press("Update workspace")
await app.waitFor("Changed files")
if (!app.layout("Collapse all")) await app.press("Expand all")
await app.waitFor("src/shell/App.tsx")
""".replace("REPO",str(f.repo))
        head=f.git_strip("rev-parse","HEAD")
        tree=f.git_strip("write-tree")
        run_steps(start+"""
await app.rightClick("src/shell")
await app.chooseMenuItem("Revert Selected Changes…")
await app.waitFor("Revert changes")
await app.press("Cancel")
await app.waitFor("Changed files")
await app.rightClick("src/shell")
await app.chooseMenuItem("Revert Selected Changes…")
await app.waitFor("Revert changes")
await app.press("Revert changes")
await app.waitFor("Revert Selected Changes succeeded")
""",env=f.env)
        assert f.file.read_text()=="const value = 0;\n"
        assert f.git_strip("rev-parse","HEAD")==head and f.git_strip("write-tree")==tree
        assert (f.repo/"新名称.txt").exists()
        f.git("restore","src/shell/App.tsx")
        f.git("switch","-q","feature/test")
        tree=f.git_strip("write-tree")
        run_steps(start+"""
await app.rightClick("src/shell/App.tsx")
await app.chooseMenuItem("Cherry-Pick Selected Changes…")
await app.waitFor("Apply changes")
await app.press("Apply changes")
await app.waitFor("Cherry-Pick Selected Changes succeeded")
""",env=f.env)
        assert f.file.read_text()=="const value = 1;\n"
        assert f.git_strip("rev-parse","HEAD")==f.git_strip("rev-parse","main^")
        assert f.git_strip("write-tree")==tree and (f.repo/"old.txt").exists()

        run_steps(start+"""
await app.rightClick("src/shell/App.tsx")
await app.chooseMenuItem("Revert Selected Changes…")
await app.waitFor("Revert changes")
await app.press("Revert changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(text=>text.includes("Selected paths have local changes")))
""",env=f.env)
        assert f.file.read_text()=="const value = 1;\n"
        assert f.git_strip("write-tree")==tree

        # 当前分支在同一行有不同的已提交内容。保留另一个文件的暂存版本。
        f.file.write_text("const value = 9;\n")
        f.git("commit","-qm","Diverged","--","src/shell/App.tsx")
        head=f.git_strip("rev-parse","HEAD")
        tree=f.git_strip("write-tree")
        conflict=start+"""
await app.rightClick("src/shell/App.tsx")
await app.chooseMenuItem("Cherry-Pick Selected Changes…")
await app.waitFor("Apply changes")
await app.press("Apply changes")
await app.waitFor("Result")
await app.waitFor("Accept right block")
"""
        run_steps(conflict+"""
await app.press("Cancel")
await app.press("Discard results")
await app.waitFor("Changed files")
""",env=f.env)
        assert f.file.read_text()=="const value = 9;\n" and f.git_strip("write-tree")==tree
        run_steps(conflict+"""
await app.press("Accept right block")
await app.waitFor("Ready to apply")
await app.press("Apply result")
await app.waitFor("Apply selected changes without staging?")
await app.press("Confirm result")
await app.waitFor("Cherry-Pick Selected Changes succeeded")
""",env=f.env)
        assert f.file.read_text()=="const value = 1;\n"
        assert f.git_strip("rev-parse","HEAD")==head and f.git_strip("write-tree")==tree
        assert not f.git("ls-files","-u")

        # 反向应用目录中两处文本冲突和一处能直接应用的补丁，最后一次确认前整批保持不变。
        group=f.repo/"bundle"
        group.mkdir()
        files=[group/name for name in ("a.txt","b.txt","c.txt")]
        for value,subject in [("base","Bundle base"),("target","Bundle change"),("later","Bundle later")]:
            for path in files:
                if value!="later" or path!=files[-1]:
                    path.write_text(value+"\n")
            f.git("add","bundle")
            f.git("commit","-qm",subject,"--","bundle")
        head=f.git_strip("rev-parse","HEAD")
        tree=f.git_strip("write-tree")
        reverse=start.replace("Update workspace","Bundle change").replace("src/shell/App.tsx","bundle/a.txt")+"""
await app.rightClick("bundle")
await app.chooseMenuItem("Revert Selected Changes…")
await app.waitFor("Revert changes")
await app.press("Revert changes")
await app.waitFor("Result")
await app.waitFor("Accept right block")
await app.press("Accept right block")
await app.waitFor("Ready to apply")
await app.press("Apply result")
await app.waitFor("Keep result and continue?")
await app.press("Confirm result")
await app.waitUntil(()=>app.texts().includes("2 / 2"))
"""
        run_steps(reverse+"""
await app.press("Cancel")
await app.press("Discard results")
await app.waitFor("Changed files")
""",env=f.env)
        assert [p.read_text() for p in files]==["later\n","later\n","target\n"]
        run_steps(reverse+"""
await app.press("Accept right block")
await app.waitFor("Ready to apply")
await app.press("Apply result")
await app.press("Confirm result")
await app.waitFor("Revert Selected Changes succeeded")
""",env=f.env)
        assert [p.read_text() for p in files]==["base\n"]*3
        assert f.git_strip("rev-parse","HEAD")==head and f.git_strip("write-tree")==tree
