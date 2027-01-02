"""在临时副本为原生菜单分配测试键，测试宿主不支持直接点击系统菜单栏。"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
env = dict(os.environ, GIT_ALLOW_PROTOCOL="file", GIT_CONFIG_GLOBAL="/dev/null",
           GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="Test", GIT_COMMITTER_NAME="Test",
           GIT_AUTHOR_EMAIL="test@example.invalid", GIT_COMMITTER_EMAIL="test@example.invalid")

with tempfile.TemporaryDirectory(dir=TEMP, prefix="gitui-menu-") as temp:
    root = Path(temp)
    app, repo = root/"probe", root/"work"
    shutil.copytree("src",app/"src")
    shutil.copytree("licenses",app/"licenses")
    shutil.copytree(Path(".")/"ext", app/"ext", ignore=shutil.ignore_patterns("target"))
    for name in ["LICENSE","THIRD_PARTY_NOTICES.md","App.tsx","theme.json", "nsh.lock","nsh.json","icon.png","tsconfig.json"]:
        shutil.copy(name,app/name)
    (app/"tests").mkdir()
    shutil.copy("tests/DesktopPreview.tsx",app/"tests/DesktopPreview.tsx")
    # 只改副本的快捷键，保留原生菜单的注册、可用状态与回调。
    # 只验证调用到 NSH 更新入口，不发起外部请求。
    release = app/"src/settings/release.ts"
    source = release.read_text()
    prompt = 'await promptForUpdate({ locale: chinese ? "zh-CN" : "en", quiet });'
    assert prompt in source
    release.write_text(source.replace(prompt, 'await Storage.setItem("manualCheck",String(!quiet));'))
    keys = {"Check for Updates…":"mod+alt+u","Keyboard Shortcuts…":"mod+5","Fetch":"mod+6","Pull…":"mod+7",
            "Push…":"mod+8","Stash Changes…":"mod+9","Force Push with Lease…":"mod+0",
            "Report an Issue":"mod+alt+i","Release History":"mod+alt+r"}
    file = app/"src/settings/menu.ts"
    code = file.read_text()
    assert "Menu.setApplicationMenu([" in code
    file.write_text(code.replace("Menu.setApplicationMenu([","publish([") + """
function publish(items:MenuItem[]) {
  const keys:Record<string,string> = KEYS;
  for (const group of items) if ("submenu" in group)
    for (const entry of group.submenu ?? []) if(entry && "label" in entry && entry.label && keys[entry.label])
      entry.shortcut=keys[entry.label];
  Menu.setApplicationMenu(items);
}
""".replace("KEYS",json.dumps(keys,ensure_ascii=False)))
    repo.mkdir()
    def git(*args):
        return subprocess.check_output([GIT,*args],cwd=repo,env=env)
    git("init","-qb","main")
    git("init","-q","--bare",str(root/"remote.git"))
    (repo/"sample").write_text("seed")
    git("add",".")
    git("commit","-qm","Seed")
    (repo/"sample").write_text("old content")
    git("commit","-qam","Recover this commit")
    lost = git("rev-parse","HEAD")
    git("reset","--hard","HEAD~1")
    original = git("rev-parse","HEAD")
    git("remote","add","origin",str(root/"remote.git"))
    git("push","-qu","origin","main")
    steps="""
await app.setViewport(1100,720)
await app.keyboard.press("mod+alt+i")
await app.waitUntil(()=>app.openedUrls().includes("PROJECT_URL/issues"))
await app.keyboard.press("mod+alt+r")
await app.waitUntil(()=>app.openedUrls().includes("PROJECT_URL/releases"))
await app.keyboard.press("mod+alt+u")
await app.waitUntil(()=>app.count("Check for updates")>0 && app.storage().manualCheck==="true")
await app.press("Close")
await app.keyboard.press("mod+5")
await app.waitFor("Search shortcuts")
await app.press("Close")
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("Seed") && app.count("id:changes-clean") > 0)
if (app.count("id:changes-clean >> Working tree clean") || app.count("id:changes-clean >> No local changes") || app.count("id:changes-clean >> Loading…")) throw Error("Unexpected Changes placeholder")
if (app.count("View History")) throw Error("Unexpected View History button in clean Changes")
await app.wait(350)
await app.keyboard.press("mod+9")
await app.waitUntil(()=>app.texts().includes("No changes to stash"))
await app.keyboard.press("mod+6")
await app.waitUntil(()=>app.texts().includes("Fetch succeeded"))
await app.wait(350)
for(const [key,field] of [["mod+7","Auto stash"],["mod+8","Source branch"],["mod+0","Force push"]]) {
  await app.keyboard.press(key)
  await app.waitFor(field)
  await app.press("Cancel")
  await app.wait(250)
}
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await app.type("Find Action","回退 hard")
await app.waitFor("Run Reset (Hard)…")
await app.keyboard.press("Enter")
await app.waitFor("Find Action")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Find Action"))
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await app.type("Find Action","Reflog")
await app.keyboard.press("Enter")
await app.waitFor("Search HEAD reflog")
await app.type("Search HEAD reflog","Recover this commit")
await app.waitUntil(()=>app.texts().some(s=>s.includes("Recover this commit")))
await app.keyboard.press("Enter")
await app.waitFor("Branch name")
await app.type("Branch name","recovered")
await app.press("Create")
await app.waitUntil(()=>app.texts().includes("Create succeeded"))
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await app.type("Find Action","控制台")
await app.waitFor("Run Git Console")
await app.keyboard.press("Enter")
await app.waitFor("Hide Git Console")
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Find Action") && app.count("Hide Git Console")===1)
await app.keyboard.press("mod+shift+l")
await app.waitUntil(()=>!app.count("Hide Git Console"))
await app.keyboard.press("mod+shift+l")
await app.waitFor("Hide Git Console")
await app.press("Maximize Git Console")
await app.keyboard.press("mod+f")
await app.waitFor("Maximize Git Console")
await app.keyboard.press("x")
await app.waitUntil(()=>app.value("Search commits")==="x")
await app.keyboard.press("mod+f")
await app.keyboard.press("Backspace")
await app.waitUntil(()=>app.value("Search commits")==="")
await app.press("Hide Git Console")
"""
    # 将弹层和编辑器焦点单独验收，避免整组步骤超过原生宿主的单测时限。
    focus="""
await app.setViewport(1100,720)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("Seed") && app.count("id:changes-clean") > 0)
for (const [key,field] of [["mod+b","Find branch"],["mod+k","Repository path"],["mod+o","Find file by name"]]) {
  for (const query of ["","main"]) {
    await app.keyboard.press(key)
    await app.waitFor(field)
    await app.wait(150)
    if (field !== "Repository path") {
      await app.keyboard.press("mod+k")
      await app.wait(100)
      if(app.count("Repository path")) throw Error("Repository picker stacked over "+field)
    }
    if(query) {
      await app.compose(field,"pin")
      await app.keyboard.press("Escape")
      await app.wait(100)
      if(!app.count(field)) throw Error("Escape dismissed picker during composition")
      await app.compose(field,"")
      await app.type(field,query)
      await app.keyboard.press("ArrowDown")
    }
    await app.keyboard.press("Escape")
    await app.wait(250)
    if(app.count(field)) throw Error("Single Escape did not close "+field+" query="+query)
  }
}
await app.type("Draft","focus")
await app.keyboard.press("mod+o")
await app.waitFor("Find file by name")
await app.keyboard.press("Escape")
await app.wait(200)
await app.keyboard.press("mod+a")
await app.keyboard.press("Backspace")
await app.waitUntil(()=>app.value("Draft")==="")
await app.keyboard.press("mod+shift+1")
await app.waitFor("Quick open")
await app.keyboard.press("mod+shift+2")
await app.waitFor("Close commit details")
await app.keyboard.press("mod+o")
await app.waitFor("Find file by name")
await app.keyboard.press("Escape")
await app.wait(200)
if(!app.count("Close commit details") || app.count("Find file by name")) throw Error("Escape changed underlying panel")
await app.keyboard.press("mod+o")
await app.waitFor("Open sample")
await app.keyboard.press("Enter")
await app.waitFor("File contents")
await app.type("File contents","!")
const draft = app.value("File contents")
await app.keyboard.press("mod+w")
await app.waitFor("Save changes before closing?")
await app.keyboard.press("mod+s")
await app.press("Cancel")
await app.waitUntil(()=>app.value("File contents")===draft)
await app.keyboard.press("mod+l")
await app.waitFor("Search commits")
await app.keyboard.press("s")
await app.waitUntil(()=>app.value("Search commits")==="s")
await app.keyboard.press("mod+shift+1")
await app.waitUntil(()=>app.value("File contents")===draft)
"""
    project_url = "https://github.com/" + json.loads((app/"nsh.json").read_text())["updater"]["github"]
    for scenario in (steps, focus):
        subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],
                   cwd=app,env=env,input=scenario.replace("ROOT",str(repo)).replace("PROJECT_URL",project_url),text=True,check=True)

    assert git("rev-parse","recovered")==lost
    assert git("rev-parse","HEAD")==original
    assert git("branch","--show-current").strip()==b"main"
    assert (repo/"sample").read_text()=="seed"
