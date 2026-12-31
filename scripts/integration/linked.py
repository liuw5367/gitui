"""真实临时工作树和本机子模块，不访问外部远端。"""
from scenarios.common import Fixture, run_steps

with Fixture() as f:
    module = f.folder / "module origin"
    f.git("init", "-q", "-b", "main", str(module))
    (module/"readme").write_text("example")
    f.git("add", ".", cwd=module)
    f.git("commit", "-qm", "Module seed", cwd=module)
    f.git("submodule", "add", "-q", str(module), "lib demo")
    f.git("commit", "-qm", "Link library", "--", ".gitmodules", "lib demo")
    f.git("submodule", "deinit", "-f", "--", "lib demo")
    target = f.folder/"linked tree"
    start = f'''
await app.setViewport(1120,840)
await app.type("Repository path","{f.repo}")
await app.press("Open")
await app.waitFor("Link library")
await app.press("Branches")
await app.waitFor("Worktrees · 1")
await app.waitFor("Submodules · 1")
'''
    run_steps(start+f'''
await app.press("New worktree")
await app.type("Worktree branch","topic/test")
await app.type("Worktree path","{target}")
await app.press("Create")
await app.waitFor("Worktrees · 2")
await app.type("Search branches and tags","topic/test")
await app.waitUntil(()=>!app.count("Submodules") && !!app.count("Open Worktrees topic/test"))
await app.clear("Search branches and tags")
await app.rightClick("Open Worktrees topic/test")
await app.chooseMenuItem("Remove worktree…")
await app.waitFor("Remove worktree")
await app.press("Remove")
await app.waitFor("Worktrees · 1")
await app.rightClick("Open Submodules lib demo")
await app.chooseMenuItem("Initialize or update…")
await app.waitFor("Initialize or update")
await app.press("Update")
await app.waitFor("Initialize or update succeeded")
await app.press("Open Submodules lib demo")
await app.waitFor("Module seed")
''',env=f.env)
    assert not target.exists()
    f.git("show-ref","--verify","refs/heads/topic/test")
    assert (f.repo/"lib demo/readme").read_text()=="example"

    run_steps(start+f"""
await app.rightClick("refs/heads/topic/test")
await app.chooseMenuItem("New worktree")
await app.waitFor("Existing local branch")
if(app.value("Worktree branch")!=="topic/test") throw Error("Wrong branch preselected")
await app.type("Worktree path","{target}")
await app.press("Create")
await app.waitFor("Worktrees · 2")
await app.rightClick("refs/heads/topic/test")
await app.chooseMenuItem("Open worktree")
await app.waitFor("linked tree")
await app.waitFor("Link library")
""",env=f.env)
    assert f.git_strip("branch","--show-current",cwd=target)=="topic/test"
    (target/"untracked").write_text("keep")
    run_steps(start.replace("Worktrees · 1","Worktrees · 2")+"""
await app.rightClick("Open Worktrees topic/test")
await app.chooseMenuItem("Remove worktree…")
await app.waitFor("Remove worktree")
await app.press("Remove")
await app.waitUntil(()=>!!app.count("View errors") || !!app.count("id:error-dialog"))
if (!app.count("id:error-dialog")) await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Worktree contains local or ignored files.")))
""",env=f.env)
    assert (target/"untracked").read_text()=="keep"
    suggested=f.repo.parent/(f.repo.name+"-topic-review")
    run_steps(start.replace("Worktrees · 1","Worktrees · 2")+f"""
await app.press("New worktree")
await app.type("Worktree branch","topic/review")
await app.press("Use suggested path")
await app.waitUntil(()=>app.value("Worktree path")==="{suggested}")
await app.press("Open after creation")
await app.press("Create")
await app.waitFor("{suggested.name}")
await app.waitFor("Link library")
""",env=f.env)
    assert f.git_strip("branch","--show-current",cwd=suggested)=="topic/review"
