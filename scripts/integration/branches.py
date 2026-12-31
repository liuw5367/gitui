"""分支与同步原生集成测试，全部仓库、远程和用户配置均限定在临时目录。"""
from pathlib import Path
import sys
import os
import subprocess
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-sync-") as folder:
    root = Path(folder)
    repo, remote, peer = (root/name for name in ["work","remote.git","peer"])
    env = dict(os.environ,GIT_ALLOW_PROTOCOL="file",GIT_CONFIG_GLOBAL="/dev/null",GIT_CONFIG_NOSYSTEM="1",
               GIT_AUTHOR_NAME="Fixture",GIT_COMMITTER_NAME="Fixture",
               GIT_AUTHOR_EMAIL="user@example.invalid",GIT_COMMITTER_EMAIL="user@example.invalid")

    def git(*args, cwd=None, date=None):
        run_env = env if date is None else {**env, "GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date}
        return subprocess.check_output([GIT,*args],cwd=cwd or repo,env=run_env,text=True).strip()

    def drive(actions,ready="id:changes-clean"):
        start = f"""
await app.setViewport(1100,720)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Seed") && app.count("{ready}") > 0)
await app.wait(300)
"""
        subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],
                       text=True,input=start+actions,env=env,check=True)

    git("init","-q","-b","main",str(repo),cwd=root)
    git("init","-q","--bare","-b","main",str(remote),cwd=root)
    (repo/"readme").write_text("base\n")
    git("add","readme")
    git("commit","-qm","Seed")
    if "cleanup" in sys.argv:
        git("branch","done")
        git("branch","develop")
        drive("""
await app.press("Branches")
await app.press("Merged branches")
await app.waitFor("Review deletion done")
if(app.count("Review deletion main")||app.count("Review deletion develop"))throw Error("Protected branch listed")
await app.press("Review deletion done")
await app.waitFor("Cancel")
await app.press("Cancel")
""")
        assert git("rev-parse","done")==git("rev-parse","HEAD")
        sys.exit(0)
    if len(sys.argv) == 1 or "tags" in sys.argv[1:]:
        drive("""
await app.rightClick("Seed")
await app.chooseMenuItem("New tag")
await app.wait(300)
await app.type("Tag name","test/seed")
await app.press("Tag")
await app.waitUntil(()=>app.texts().includes("Tag succeeded"))
await app.waitUntil(()=>app.count("Current HEAD")===1 && app.count("refs/tags/test/seed")>0 && app.count("refs/heads/main")>0)
await app.setViewport(760,480)
await app.waitUntil(()=>app.texts().includes("HEAD") && app.texts().includes("+1") && app.texts().includes("Seed"))
await app.press("Copy reference")
await app.chooseMenuItem("refs/tags/test/seed")
await app.waitUntil(()=>app.clipboard()==="refs/tags/test/seed")
    """)
        assert git("rev-parse","refs/tags/test/seed")==git("rev-parse","HEAD")
    else:
        git("tag","test/seed")
    git("remote","add","origin",str(remote))
    git("push","-qu","origin","main")
    git("push","-q","origin","main:topic")
    if len(sys.argv) == 1 or "tags" in sys.argv[1:]:
        drive("""
await app.press("Branches")
await app.rightClick("Seed")
await app.chooseMenuItem("New tag")
await app.wait(300)
await app.type("Tag name","test/annotated")
await app.type("Tag message","Release notes")
await app.press("Create & Push")
await app.waitUntil(()=>app.texts().includes("Create & Push succeeded"))
if (!app.texts().some(t=>t.startsWith("Local ·"))) throw Error("Tag push switched panels")
    """)
        assert git("cat-file","-t","refs/tags/test/annotated",cwd=remote)=="tag"
        assert "Release notes" in git("cat-file","-p","refs/tags/test/annotated",cwd=remote)
        assert git("rev-parse","refs/tags/test/annotated^{}",cwd=remote)==git("rev-parse","HEAD")
        assert not git("tag","--list","test/seed",cwd=remote)
    assert git("rev-parse","--abbrev-ref","@{u}")=="origin/main"
    git("branch","local")
    def suite(name):
        return len(sys.argv)==1 or name in sys.argv[1:]

    def sync_action(label, action, confirm=True):
        menu = "Fetch" if action.startswith("Fetch") else "Pull" if action.startswith("Pull") else "Push"
        button = f'await app.press("{action}")' if confirm else ""
        return f"""
await app.rightClick("{menu} actions")
await app.chooseMenuItem("{label}")
await app.wait(250)
{button}
await app.waitUntil(() => app.texts().includes("{action} succeeded"))
await app.wait(350)
"""

    if suite("branch-controls"):
        git("branch","alignFolder/alignChild")
        git("branch","alignPeer")
        drive("""
await app.press("Branches")
await app.waitFor("Upstream origin/main")
if (app.texts().includes("origin/main") || app.count("Upstream origin/local")) throw Error("Unexpected upstream label")
await app.press("Local/alignFolder")
await app.waitFor("alignChild")
const [folder,peer,child] = ["alignFolder","alignPeer","alignChild"].map(name=>app.layout(name))
if (!folder || !peer || !child || folder.x!==peer.x || child.x-folder.x!==8)
  throw Error("Branch alignment "+JSON.stringify([folder,peer,child]))
const star = "Add favorite refs/heads/main"
for (const [width, height] of [[1100,720],[760,720],[1100,480],[760,480]]) {
  await app.setViewport(width,height)
  const last = " >> nth=" + (app.count("Upstream origin/main") - 1)
  const cloud = app.layout("Upstream origin/main" + last)
  const favorite = app.layout(star + last)
  if (!cloud || !favorite || cloud.clipped || favorite.clipped || cloud.x >= favorite.x) throw Error("Cloud must precede favorite")
  await app.press("Switch branch")
  await app.type("Find branch", "main")
  const actions = ["Locate in history >> nth=0", star + " >> nth=" + (app.count(star) - 1), "Actions main"].map(s=>app.layout(s))
  const [locate, add, menu] = actions
  if (actions.some(v=>!v || v.hidden || v.clipped || v.width !== locate.width || v.height !== locate.height) || !(locate.x < add.x && add.x < menu.x)) throw Error(JSON.stringify(actions))
  const results = app.layout("id:branch-picker-results")
  const gutter = results && menu ? results.x + results.width - menu.x - menu.width : 0
  if (gutter < 12 || gutter > 14) throw Error("Branch scrollbar gutter: "+JSON.stringify({results,menu,gutter}))
  await app.press("Locate in history >> nth=0")
  await app.waitUntil(()=>!app.count("Find branch"))
}
""")

        git("branch","-d","alignFolder/alignChild","alignPeer")

    if suite("fetch"):
        git("branch","incoming",cwd=remote)
        git("branch","-d","topic",cwd=remote)
        drive('''
await app.press("Fetch actions")
await app.waitUntil(()=>app.texts().includes("Fetch succeeded"))
'''+sync_action("Fetch all","Fetch all",False))
        assert git("branch","-r","--list","origin/topic")
        assert git("branch","-r","--list","origin/incoming")
        drive(sync_action("Fetch & prune origin…","Fetch & prune"))
        assert not git("branch","-r","--list","origin/topic")
        git("push","-q","origin","main:topic")

    if suite("ref-menus"):
        git("branch","topic")
        git("tag","-am","Menu fixture","main")
        drive("""
await app.press("Branches")
await app.rightClick("Seed")
await app.waitUntil(()=>!!app.menu()?.length)
const labels=app.menu().map(item=>item.label)
const reset=labels.findIndex(label=>label.startsWith("Reset to This Commit > "))
if(reset<0 || labels.indexOf("Compare > Compare with Working Tree")<=reset || labels.indexOf("Copy > Copy Commit Hash")<=reset || labels.indexOf("Copy > Copy commit message")<=reset)throw Error("Unexpected commit menu order: "+labels.join(", "))
for (const expected of ["local > Compare > Compare with HEAD", "local > Copy > Copy Branch Name", "test/seed > Copy > Copy Tag Name", "test/seed > Copy > Copy reference"]) {
  if (!labels.includes(expected)) throw Error("Missing submenu item: "+expected+" in "+labels.join(", "))
}
for(const [prefix,first,last] of [["local","Switch","Delete branch"],["origin/topic","Create Tracking Branch","Delete remote branch"],["test/seed","Show Tag Details","Delete tag"]]){
  const entries=labels.filter(label=>label.startsWith(prefix+" > "))
  if(entries[0]!==prefix+" > "+first || entries.at(-1)!==prefix+" > "+last)throw Error("Reference command order: "+entries.join(", "))
}
for (const expected of ["local > Push branch", "main · Local > Push branch", "origin/main > Delete remote branch", "origin/topic > Delete remote branch", "main · Tags > Push tag", "test/seed > Delete tag", "New tag"]) {
  if (!labels.includes(expected)) throw Error("Missing menu item: "+expected+" in "+labels.join(", "))
}
if (labels.indexOf("local > Push branch") >= labels.indexOf("origin/topic > Delete remote branch") ||
    labels.indexOf("origin/topic > Delete remote branch") >= labels.indexOf("test/seed > Delete tag") ||
    labels.indexOf("test/seed > Delete tag") >= labels.indexOf("New tag")) throw Error("Bad menu group order")
await app.chooseMenuItem("local > Push branch")
await app.wait(350)
await app.waitUntil(()=>app.texts().includes("Push ref succeeded"))
await app.waitFor("Upstream origin/local")
if (!app.texts().some(t=>t.startsWith("Local ·"))) throw Error("Push branch switched panels")
await app.rightClick("Seed")
await app.chooseMenuItem("main · Tags > Push tag")
await app.wait(350)
await app.waitUntil(()=>app.count("Cancel push")===0 && app.texts().includes("Push ref succeeded"))
await app.press("Branches")
await app.rightClick("Locate refs/tags/main")
await app.waitUntil(()=>!!app.menu()?.length)
const tagActions=labels.filter(label=>label.startsWith("main · Tags > ")).map(label=>label.slice("main · Tags > ".length))
if (JSON.stringify(app.menu().map(item=>item.label))!==JSON.stringify(tagActions)) throw Error("Sidebar and History menus differ")
await app.chooseMenuItem("Show Tag Details")
await app.waitFor("Menu fixture")
await app.keyboard.press("Escape")
await app.rightClick("Locate refs/tags/main")
await app.chooseMenuItem("Delete tag")
await app.waitFor("Delete tag")
await app.press("Delete tag")
await app.waitUntil(()=>app.texts().includes("Delete tag succeeded"))
await app.rightClick("Seed")
await app.chooseMenuItem("origin/topic > Delete remote branch")
await app.waitFor("Delete remote branch")
await app.press("Delete remote branch")
await app.waitUntil(()=>app.texts().includes("Delete remote branch succeeded"))
""")
        assert git("branch","--show-current")=="main"
        assert git("rev-parse","refs/heads/local",cwd=remote)==git("rev-parse","refs/heads/local")
        assert git("rev-parse","--abbrev-ref","local@{u}")=="origin/local"
        assert git("config","--get","branch.local.remote")=="origin"
        assert git("config","--get","branch.local.merge")=="refs/heads/local"
        assert not git("tag","--list","main")
        assert git("cat-file","-t","refs/tags/main",cwd=remote)=="tag"
        assert not git("branch","--list","topic",cwd=remote)
        assert git("branch","--list","topic")
        git("push","-q","origin","main:topic")
        changed=git("commit-tree","-m","Remote advanced","-p","topic","topic^{tree}",cwd=remote)
        git("update-ref","refs/heads/topic",changed,cwd=remote)
        drive("""
await app.rightClick("Seed")
await app.chooseMenuItem("origin/topic > Delete remote branch")
await app.waitFor("Delete remote branch")
await app.press("Delete remote branch")
await app.waitUntil(()=>app.count("View errors")===1)
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("stale info")))
await app.press("OK")
""")
        assert git("rev-parse","refs/heads/topic",cwd=remote)==changed
        git("update-ref","refs/heads/topic",git("rev-parse","HEAD"),cwd=remote)
        git("branch","-d","topic")

    if suite("remotes"):
        second=root/"second.git"
        git("remote","add","backup",str(remote))
        git("remote","set-url","--push","backup",str(remote))
        git("branch","folder/collapsed-leaf")
        drive(f"""
await app.press("Branches")
await app.waitFor("Remote actions backup")
const sections=app.texts().filter(t=>t.startsWith("Local ·") || t.startsWith("Remotes ·") || t.startsWith("Tags ·"))
if (sections.map(t=>t.split(" · ")[0]).join()!=="Local,Remotes,Tags") throw Error("Wrong section order")
if (app.count("Locate refs/remotes/origin/topic") || app.count("Locate refs/heads/folder/collapsed-leaf")) throw Error("Unexpected expanded folder")
await app.press("Local/folder")
await app.waitFor("Locate refs/heads/folder/collapsed-leaf")
await app.press("Remote origin")
await app.waitFor("Locate refs/remotes/origin/topic")
await app.rightClick("Locate refs/remotes/origin/topic")
await app.waitUntil(()=>!!app.menu()?.some(item=>item.label==="Delete remote branch"))
if (app.menu()?.some(item=>item.label==="Remove remote")) throw Error("Remote repository action on branch")
await app.closeMenu()
await app.wait(350)
await app.press("Remote actions backup")
await app.waitUntil(()=>!!app.menu()?.some(item=>item.label==="Edit remote URL"))
await app.chooseMenuItem("Edit remote URL")
await app.waitFor("Remote URL")
await app.clear("Remote URL")
await app.type("Remote URL","{second}")
await app.press("Save")
await app.waitUntil(()=>app.texts().includes("Edit remote succeeded"))
await app.waitFor("Remote actions backup")
if (app.texts().some(t=>t.includes("second.git"))) throw Error("URL visible in tree")
""")
        assert git("remote","get-url","backup")==str(second)
        assert git("remote","get-url","--push","backup")==str(remote)
        git("branch","-d","folder/collapsed-leaf")
        assert git("remote","get-url","origin")==str(remote)
        drive("""
await app.press("Branches")
await app.waitFor("Remote actions backup")
await app.press("Remote actions backup")
await app.chooseMenuItem("Remove remote")
await app.waitFor("Remove remote")
await app.press("Remove remote")
await app.waitUntil(()=>app.texts().includes("Remove remote succeeded"))
""")
        assert git("remote")=="origin"

    if suite("delete"):
        git("switch","-qc","unmerged")
        git("commit","--allow-empty","-qm","Unmerged work")
        git("push","-qu","origin","HEAD:refs/heads/feature/remote-name")
        git("switch","-q","main")
        drive("""
await app.rightClick("Unmerged work")
await app.chooseMenuItem("unmerged > Delete branch")
await app.waitFor("Delete remote")
await app.waitUntil(()=>app.texts().includes("origin · refs/heads/feature/remote-name"))
await app.press("Delete remote")
await app.press("Delete")
await app.waitFor("Force delete")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.texts().includes("Force delete"))
""")
        assert git("branch","--list","unmerged")
        assert git("branch","--list","feature/remote-name",cwd=remote)
        drive("""
await app.rightClick("Unmerged work")
await app.chooseMenuItem("unmerged > Delete branch")
await app.waitFor("Delete remote")
await app.press("Delete remote")
await app.press("Delete")
await app.waitFor("Force delete")
await app.press("Force delete")
await app.waitUntil(()=>app.texts().includes("Delete succeeded"))
""")
        assert not git("branch","--list","unmerged")
        assert not git("branch","--list","feature/remote-name",cwd=remote)

        # 远程已被他人更新时，本地删除成功，远程的租约检查应拒绝删除。
        git("push","-q","origin","main:remote-advanced")
        git("branch","--track","stale-local","origin/remote-advanced")
        advanced=git("commit-tree","-m","Remote advanced","-p","refs/heads/main","refs/heads/main^{tree}",cwd=remote)
        git("update-ref","refs/heads/remote-advanced",advanced,cwd=remote)
        drive("""
await app.press("Switch branch")
await app.press("Actions stale-local")
await app.chooseMenuItem("Delete branch")
await app.waitFor("Delete remote")
await app.press("Delete remote")
await app.press("Delete")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Local branch deleted.")))
await app.press("OK")
""")
        assert not git("branch","--list","stale-local")
        assert git("rev-parse","refs/heads/remote-advanced",cwd=remote)==advanced

        # 从分支面板删除独有提交的本地分支，面板保持打开，历史移除该提交。
        isolated=git("commit-tree","-m","Local only history","-p","main","main^{tree}")
        git("branch","isolated",isolated)
        drive("""
await app.waitFor("Local only history")
await app.press("Branches")
await app.waitFor("Locate refs/heads/isolated")
await app.press("Locate refs/heads/isolated")
await app.rightClick("Locate refs/heads/isolated")
await app.chooseMenuItem("Show in History")
await app.waitFor("Local only history")
await app.wait(350)
await app.press("Switch branch")
await app.waitFor("Actions isolated")
await app.press("Actions isolated")
await app.chooseMenuItem("Delete branch")
await app.waitFor("Delete")
await app.press("Delete")
await app.waitFor("Force delete")
await app.press("Force delete")
await app.waitUntil(()=>app.texts().includes("Delete succeeded"))
await app.waitFor("Locate refs/heads/main")
await app.waitUntil(()=>!app.texts().includes("Local only history"))
""")
        assert not git("branch","--list","isolated")

        # 删除选中的远程分支后仍留在分支面板，历史提交由 main 保留。
        drive("""
await app.press("Branches")
await app.waitFor("Remote origin")
await app.press("Remote origin")
await app.waitFor("Locate refs/remotes/origin/topic")
await app.press("Locate refs/remotes/origin/topic")
await app.rightClick("Locate refs/remotes/origin/topic")
await app.chooseMenuItem("Show in History")
await app.wait(350)
await app.press("Switch branch")
await app.waitFor("Actions origin/topic")
await app.press("Actions origin/topic")
await app.chooseMenuItem("Delete remote branch")
await app.waitFor("Delete remote branch")
await app.press("Delete remote branch")
await app.waitUntil(()=>app.texts().includes("Delete remote branch succeeded"))
await app.waitFor("Locate refs/heads/main")
await app.waitFor("Seed")
""")
        assert not git("branch","--list","topic",cwd=remote)

    if suite("branches"):
        drive("""
await app.press("Branches")
await app.press("Switch branch")
await app.waitUntil(()=>app.texts().includes("origin/topic"))
if (app.texts().includes("Local") || app.texts().includes("Remotes")) throw Error("Unexpected branch kind label")
await app.press("Switch to local")
await app.waitUntil(() => app.texts().includes("Switch succeeded") && app.texts().includes("local"))
await app.press("Switch branch")
await app.type("Find branch","topic")
await app.keyboard.press("ArrowDown")
await app.keyboard.press("Enter")
await app.waitUntil(() => app.texts().includes("Track succeeded"))
""")
        assert git("branch","--show-current")=="topic"
        assert git("rev-parse","--abbrev-ref","@{u}")=="origin/topic"
        def menu(branch, title, action, name=""):
            enter = f'await app.type("Branch name","{name}")' if name else ""
            return f"""
await app.press("Switch branch")
await app.press("Actions {branch}")
await app.chooseMenuItem("{title}")
await app.wait(240)
{enter}
await app.keyboard.press("Enter")
await app.waitUntil(() => app.texts().includes("{action} succeeded"))
await app.wait(350)
if (!app.texts().some(t=>t.startsWith("Local ·"))) throw Error("{action} switched panels")
"""
        drive(
            'await app.press("Branches")\n'
            + menu("topic","New branch","Create","feature/ui")
            + menu("feature/ui","Rename branch","Rename","feature/new")
            + menu("local","Delete branch","Delete")
        )
        assert git("branch","--show-current")=="feature/new"
        assert not git("branch","--list","local","feature/ui")
        drive("""
await app.rightClick("Seed")
await app.chooseMenuItem("Check Out Detached HEAD")
await app.waitUntil(() => app.texts().includes("Detached") && app.count("Current HEAD")===1)
await app.rightClick("Seed")
await app.chooseMenuItem("New branch")
await app.wait(250)
await app.type("Branch name","from-history")
await app.press("Switch to new branch")
await app.press("Create")
await app.waitUntil(() => app.texts().includes("Create succeeded"))
""")
        assert not git("branch","--show-current")
        assert git("rev-parse","from-history")==git("rev-parse","HEAD")

    def advance(path, title, cwd):
        (cwd/path).write_text(title+"\n")
        git("add",path,cwd=cwd)
        git("commit","-qm",title,cwd=cwd)

    if suite("pull"):
        git("switch","-q","main")
        git("clone","-q",str(remote),str(peer))
        advance("upstream","First update",peer)
        git("push","-q",cwd=peer)
        def pull_with_stash(action):
            (repo/"readme").write_text("index edit")
            git("add","readme")
            (repo/"readme").write_text("local edit")
            direct='await app.press("Pull actions")\nawait app.waitUntil(()=>app.texts().includes("Pull succeeded"))'
            drive(direct if action=="Pull" else sync_action(action+"…",action),"Changes")
            assert git("show",":readme")=="index edit"
            assert (repo/"readme").read_text()=="local edit"
            assert not git("stash","list")
            git("restore","--staged","--worktree","readme")
        pull_with_stash("Pull")
        assert (repo/"upstream").read_text()=="First update\n"
        advance("upstream","Second update",peer)
        git("push","-q",cwd=peer)
        advance("mine","Local work",repo)
        pull_with_stash("Pull with rebase")
        assert git("rev-parse","HEAD^")==git("rev-parse","origin/main")
        assert git("log","-1","--format=%s")=="Local work"
        git("switch","-q","main")

    if suite("push"):
        # branches 用例会删除 local，组合运行时补回推送所需的测试分支。
        if not git("branch","--list","local"):
            git("branch","local","main")
        git("switch","-qc","publish-me")
        drive("""
await app.press("Push actions")
await app.waitFor("Target branch")
await app.press("Publish with upstream")
await app.waitFor("Publish")
await app.press("Publish")
await app.waitUntil(()=>app.texts().includes("Publish succeeded"))
""")
        assert git("rev-parse","--abbrev-ref","@{u}")=="origin/publish-me"
        advance("published","Published",repo)
        drive('''
await app.press("Branches")
await app.type("Search commits","Seed")
await app.waitUntil(()=>!app.texts().includes("Published"))
await app.press("Push actions")
await app.waitUntil(()=>app.texts().includes("Push succeeded"))
if (app.value("Search commits")!=="Seed") throw Error("Push cleared the history filter")
if (app.texts().includes("Published")) throw Error("Push did not preserve the history filter")
if (!app.texts().some(t=>t.startsWith("Local ·"))) throw Error("Push switched panels")
await app.clear("Search commits")
await app.waitUntil(()=>app.texts().includes("Published"))
''')
        assert git("rev-parse","HEAD")==git("rev-parse","publish-me",cwd=remote)
        drive("""
await app.rightClick("Push actions")
await app.waitFor("Target branch")
await app.press("Source branch")
await app.press("local")
await app.waitUntil(()=>app.value("Target branch")==="local")
await app.wait(300)
await app.press("Choose target branch")
await app.press("topic")
await app.waitUntil(()=>app.value("Target branch")==="topic")
await app.clear("Target branch")
await app.type("Target branch","new/from-ui")
await app.press("Push")
await app.waitUntil(()=>app.texts().includes("Push to succeeded"))
""")
        assert git("rev-parse","local")==git("rev-parse","refs/heads/new/from-ui",cwd=remote)
        assert git("branch","--show-current")=="publish-me"

    if suite("lease"):
        git("switch","-qc","lease-demo")
        base = git("rev-parse","HEAD")
        advance("original","Original",repo)
        git("push","-qu","origin","lease-demo")
        git("commit","--amend","-qm","Replacement")
        def force(result):
            if result == "stale info":
                after = """await app.waitUntil(()=>app.count("View errors")===1)
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("stale info")))
await app.press("OK")"""
            else:
                after = f'await app.waitUntil(() => app.texts().some(t => t.includes("{result}")))'
            drive(f"""
await app.rightClick("Push actions")
await app.waitFor("Force push with lease")
await app.setViewport(650,440)
await app.press("Force push with lease")
await app.wait(250)
await app.waitUntil(()=>app.texts().includes("Source branch") && app.texts().includes("Target branch"))
await app.waitUntil(()=>app.texts().includes("Remote commits to replace · 1") && app.texts().includes("Local only · 1"))
if (app.count("Confirm remote branch")) throw Error("Force push should not require retyping the target")
await app.press("Force push")
{after}
""")
        force("Force push succeeded")
        assert git("rev-parse","HEAD")==git("rev-parse","lease-demo",cwd=remote)
        git("update-ref","refs/heads/lease-demo",base,cwd=remote)
        git("commit","--amend","-qm","Stale replacement")
        force("stale info")
        assert git("rev-parse","lease-demo",cwd=remote)==base

    def integrate(branch, action):
        title = "Merge into current" if action=="Merge" else "Rebase current onto selected"
        return f"""
await app.press("Switch branch")
await app.press("Actions {branch}")
await app.chooseMenuItem("{title}")
await app.wait(250)
"""
    if suite("integrate"):
        git("switch","-qc","source")
        advance("source","First source",repo)
        git("switch","-qc","destination","HEAD^")
        advance("local","First local",repo)
        (repo/"readme").write_text("index only\n")
        git("add","readme")
        (repo/"readme").write_text("keep edits\n")
        drive(integrate("source","Merge")+"""
await app.waitUntil(() => app.texts().includes("Merge succeeded"))
""","Changes")
        assert (repo/"readme").read_text()=="keep edits\n"
        assert git("show",":readme")=="index only"
        assert git("rev-parse","HEAD^2")==git("rev-parse","source")
        git("switch","-q","source")
        (repo/"another").write_text("Second source\n")
        git("add","another")
        git("commit","-qm","Second source","--","another")
        git("switch","-q","destination")
        drive('''
await app.type("Search commits","Seed")
await app.waitUntil(()=>app.count("Loaded commits 1–1")>0)
'''+integrate("source","Rebase")+"""
await app.waitUntil(() => app.texts().includes("Rebase succeeded") && app.texts().includes("First local"))
""","Changes")
        assert (repo/"readme").read_text()=="keep edits\n"
        assert git("show",":readme")=="index only"
        assert git("rev-parse","HEAD^")==git("rev-parse","source")
        assert not git("stash","list")
        git("restore","--staged","--worktree","readme")

    if suite("conflict"):
        git("switch","-qc","left")
        advance("readme","Left edit",repo)
        git("switch","-qc","right","HEAD^")
        advance("readme","Right edit",repo)
        before=git("rev-parse","HEAD")
        for action in ["Merge","Rebase"]:
            drive(integrate("left",action)+f"""
await app.waitUntil(() => app.texts().includes("{action} in progress") && app.texts().includes("1 conflicted file"))
const abort=app.layout("Abort"), review=app.layout("Review conflicts")
if (!abort || !review || app.layout("Resolved files") || !(abort.x < review.x)) throw Error("Review conflicts is not the rightmost action")
await app.press("Abort")
await app.waitFor("Confirm Abort")
if (app.layout("Abort") || app.layout("Resolved files") || app.layout("Review conflicts")) throw Error("Action buttons must hide during confirmation")
if (!app.texts().includes("Discard resolution edits and abort?")) throw Error("Confirmation prompt must show in the status row")
const divider=app.layout("id:recovery-confirm-divider"), toolbar=app.layout("Repository title bar"), confirm=app.layout("Confirm Abort"), cancel=app.layout("Cancel")
if (!divider || !toolbar || !confirm || !cancel || divider.height !== 1 || divider.width < toolbar.width - 2 || Math.abs(confirm.y - cancel.y) > 1 || confirm.y < divider.y)
  throw Error("Expected a compact confirmation row below a full-width divider")
await app.press("Confirm Abort")
await app.waitUntil(() => app.texts().includes("Abort succeeded"))
""")
            assert git("rev-parse","HEAD")==before
            assert not git("status","--porcelain")
            assert git("branch","--show-current")=="right"
        drive(integrate("left","Merge")+"""
await app.waitUntil(() => app.texts().includes("Merge in progress") && app.texts().includes("1 conflicted file"))
""")
        (repo/"readme").write_text("Resolved\n")
        drive("""
await app.waitUntil(() => app.texts().includes("Merge in progress") && app.texts().includes("1 conflicted file"))
await app.press("Review conflicts")
await app.waitFor("Mark resolved")
await app.press("Mark resolved")
await app.press("Confirm Mark resolved")
await app.waitUntil(() => app.texts().includes("Merge in progress") && app.texts().includes("Ready to continue"))
await app.press("Continue")
await app.waitUntil(() => app.texts().includes("Continue succeeded"))
""","Conflicts")
        assert git("rev-parse","HEAD^2")==git("rev-parse","left")
        assert git("show","HEAD:readme")=="Resolved"
        git("switch","-qc","replay",before)
        drive(integrate("left","Rebase")+"""
await app.waitUntil(() => app.texts().includes("Rebase in progress") && app.texts().includes("1 conflicted file"))
""")
        (repo/"readme").write_text("Replayed\n")
        drive("""
await app.waitUntil(() => app.texts().includes("Rebase in progress") && app.texts().includes("1 conflicted file"))
await app.press("Review conflicts")
await app.waitFor("Mark resolved")
await app.press("Mark resolved")
await app.press("Confirm Mark resolved")
await app.waitUntil(() => app.texts().includes("Rebase in progress") && app.texts().includes("Ready to continue"))
await app.press("Continue")
await app.waitUntil(() => app.texts().includes("Continue succeeded"))
""","Conflicts")
        assert git("rev-parse","HEAD^")==git("rev-parse","left")
        assert git("show","HEAD:readme")=="Replayed"
        # 继续变基后重新打开仓库，即使仍残留 REBASE_HEAD，也必须可以切换分支。
        drive("""
await app.press("Switch branch")
await app.waitUntil(() => app.texts().includes("New branch"))
""")

    if suite("sidebar"):
        Path("files.local/shots").mkdir(parents=True,exist_ok=True)
        drive("""
await app.press("Switch branch")
await app.wait(300)
await app.screenshot("files.local/shots/branch-picker.png")
await app.press("New branch")
await app.type("Branch name","quick-start")
await app.press("Create")
await app.waitUntil(() => app.texts().includes("quick-start") && app.texts().includes("Create succeeded"))
await app.press("Branches")
await app.rightClick("main >> nth=0")
await app.chooseMenuItem("Switch")
await app.waitUntil(() => app.texts().includes("Switch succeeded"))
""")
        assert git("branch","--show-current")=="main"

    if suite("auto-stash"):
        git("switch","-qc","stash-source")
        advance("feature","Feature",repo)
        git("switch","-q","main")
        advance("local","Local",repo)
        (repo/"readme").write_text("index only\n")
        git("add","readme")
        (repo/"readme").write_text("work edit\n")
        drive("""
await app.press("Settings")
await app.waitFor("Settings pages")
await app.press("Git defaults")
await app.waitFor("Auto stash by default")
await app.press("Off >> nth=0")
await app.waitUntil(()=>JSON.parse(app.storage()["gitui.settings.1"] ?? "{}").git?.autoStash===false)
await app.press("Close")
await app.waitFor("Switch branch")
await app.press("Switch branch")
await app.press("Actions stash-source")
await app.chooseMenuItem("Merge into current")
await app.waitUntil(()=>app.texts().includes("Auto stash"))
if (app.count("Merge") === 0) throw Error("Expected merge dialog when auto stash is off")
await app.press("Merge")
await app.waitUntil(()=>app.texts().includes("Merge succeeded"))
await app.wait(300)
if (app.texts().some(t=>t.includes("Auto stash"))) throw Error("Merge dialog stayed open")
""","Changes")
        assert (repo/"readme").read_text()=="work edit\n"
        assert git("show",":readme")=="index only"
        assert not git("stash","list")
        assert "Merge" in git("log","-1","--format=%s")
        # 清除本用例刚验证过的两层修改，避免后续标签场景等待干净工作树。
        git("restore","--source=HEAD","--staged","--worktree","--","readme")

    if suite("tag-order"):
        git("switch","-q","main")
        for name in git("tag","--list").splitlines():
            git("tag","-d",name)
        (repo/"tag-order").write_text("old\n")
        git("add","tag-order")
        git("commit","-qm","Older tag target",date="2024-01-01T00:00:00Z")
        git("tag","v1")
        (repo/"tag-order").write_text("new\n")
        git("add","tag-order")
        git("commit","-qm","Newer tag target",date="2024-02-01T00:00:00Z")
        git("tag","-am","Release 2","v2",date="2024-02-01T00:00:00Z")
        drive("""
await app.press("Branches")
await app.type("Search branches and tags","v")
await app.waitFor("Locate refs/tags/v2")
const newer=app.layout("Locate refs/tags/v2")!, older=app.layout("Locate refs/tags/v1")!
if (!newer || !older || newer.y >= older.y) throw Error("Tags are not sorted newest first")
""")
