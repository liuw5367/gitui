"""工具设置仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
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

# 保持临时仓库完整路径在欢迎页 56 字符的显示范围内，便于精确核对扫描结果。
with tempfile.TemporaryDirectory(dir=TEMP,prefix="zs-") as folder:
    root=Path(folder)
    repo=root/"工作 repo"
    alias=Path("/tmp")/root.name/repo.name
    repo.mkdir()
    second=root/"other scan"
    other=second/"Second repo"
    other.mkdir(parents=True)
    subprocess.run([GIT,"-C",str(other),"init","-qb","main"],check=True)
    transient=root/"temporary"
    nested=transient/"nested"/"Third repo"
    nested.mkdir(parents=True)
    subprocess.run([GIT,"-C",str(nested),"init","-qb","main"],check=True)
    git("init","-qb","main")
    add("base","Seed")
    (repo/"base").write_text("edited")
    tools=root/"custom tools"
    tools.mkdir()
    for name in ["git","node","npx"]:
        target=tools/name
        target.write_text("#!/bin/sh\n"+('echo invoked >> "'+str(root/'git-log')+'"\nexec "'+GIT+'" "$@"\n' if name=="git" else 'echo fixture-'+name+'\n'))
        target.chmod(0o755)
    hook=repo/".git/hooks/pre-commit"
    hook.write_text('#!/bin/sh\nset -e\ntest "$(node --version)" = fixture-node\ntest "$(npx --version)" = fixture-npx\n')
    hook.chmod(0o755)
    steps=f"""
await app.setViewport(760,480)
await app.keyboard.press("mod+,")
await app.waitUntil(()=>app.texts().includes("Application") && app.texts().includes("Git"))
await app.press("Dark")
await app.press("Light")
await app.press("System")
await app.press("Shortcuts")
await app.type("Search shortcuts","Switch repository")
await app.press("Edit switcher")
await app.wait(200)
await app.keyboard.press("mod+o")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Replaces shortcut")))
await app.keyboard.press("mod+shift+k")
await app.press("Assign")
await app.press("Appearance")
await app.press("Interface font")
await app.waitFor("Search fonts")
await app.type("Search fonts","PingFang")
await app.waitUntil(()=>app.texts().some(t=>t.includes("PingFang SC")))
const pingfang = app.texts().find(t=>t.includes("PingFang SC"))!
await app.press(pingfang)
await app.press("16")
await app.press("Relaxed")
await app.waitUntil(()=>app.texts().some(t=>t.includes("16 pt")))
await app.press("Editor")
await app.press("Font family")
await app.waitFor("Search fonts")
await app.type("Search fonts","Monaco")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Monaco")))
const monaco = app.texts().find(t=>t.includes("Monaco"))!
await app.press(monaco)
await app.press("Font size")
await app.press("14 pt")
await app.waitUntil(()=>app.texts().includes("14 pt"))
await app.press("Diff viewer")
await app.press("Replace History")
await app.press("Split")
await app.press("Character")
await app.press("Updates")
await app.press("View licenses")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("MIT License") && t.includes("Copyright (c) 2026 liuw") && t.includes("native-shell/nsh-ui") && !t.includes("Morris Liu") && t.includes("Cole Bemis")))
await app.press("Hide licenses")
await app.press("Never")
await app.waitUntil(()=>app.texts().includes("Only checks when you request it."))
await app.press("Every launch")
await app.press("Weekly")
await app.press("Tools")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("git version ")) && app.texts().some(t=>t.endsWith("/git")))
if (app.value("git path")) throw Error("System path must remain a hint")
await app.type("git path","{tools}/git")
await app.press("Reset paths")
await app.waitFor("Reset tool paths?")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Reset tool paths?"))
if(app.value("git path")!=="{tools}/git")throw Error("Cancel cleared paths")
await app.press("Reset paths")
await app.waitFor("Reset tool paths?")
await app.press("Reset")
await app.waitUntil(()=>!app.value("git path"))
await app.type("git path","{tools}/git")
await app.type("node path","{tools}/node")
await app.type("npx path","{tools}/npx")
await app.press("Detect")
await app.waitUntil(()=>app.texts().some(t=>t.includes("fixture-npx")))
await app.press("General")
await app.press("Tools")
await app.waitUntil(()=>app.texts().includes("fixture-node") && app.texts().includes("fixture-npx"))
await app.press("Repositories")
await app.type("Scan folder","{alias}")
await app.press("Scan")
await app.waitUntil(()=>app.texts().includes("{alias}"))
await app.press("Add scan folder")
await app.type("Scan folder 2","{second}")
await app.press("Scan >> nth=1")
await app.waitUntil(()=>app.texts().includes("{alias}") && app.texts().includes("{other}"))
await app.waitUntil(()=>JSON.parse(app.storage()["gitui.settings.1"] ?? "{{}}").repositories?.length===2)
await app.press("Close")
await app.waitUntil(()=>!app.count("Settings pages"))
const savedScan=JSON.parse(app.storage()["gitui.settings.1"])
if (savedScan.keys.switcher!=="mod+shift+k") throw Error("Shortcut not saved: "+savedScan.keys.switcher)
if (savedScan.roots.length!==2 || savedScan.repositories.length!==2) throw Error("Multi-folder scan was not saved")
await app.type("Repository path","{transient}")
await app.press("Scan")
await app.waitUntil(()=>app.texts().includes("{nested}") && !app.texts().includes("{alias}") && !app.count("Scan folders"))
await app.clear("Repository path")
await app.waitFor("工作 repo")
if (JSON.parse(app.storage()["gitui.settings.1"]).roots.length!==2) throw Error("Temporary scan changed saved folders")
await app.press("工作 repo")
await app.waitUntil(()=>app.texts().includes("Seed"))
await app.waitUntil(()=>JSON.parse(app.storage()["diff.preferences.v1"]).family==="Monaco" && JSON.parse(app.storage()["diff.preferences.v1"]).size===14)
await app.waitUntil(()=>JSON.parse(app.storage()["diff.preferences.v1"]).diffOverHistory===true)
await app.waitUntil(()=>JSON.parse(app.storage()["diff.preferences.v1"]).inline==="char" && JSON.parse(app.storage()["diff.preferences.v1"]).mode==="Split")
await app.keyboard.press("mod+k")
await app.wait(160)
if (app.texts().includes("Switch repository")) throw Error("Stale shortcut")
await app.keyboard.press("mod+shift+k")
await app.waitUntil(()=>app.texts().includes("Switch repository"))
if (app.texts().includes("Scanned repositories")) throw Error("Scanned repositories should be hidden without a query")
await app.type("Repository path","repo")
await app.waitFor("Scanned repositories")
const listing=app.texts()
if (!(listing.indexOf("Recent repositories") < listing.indexOf("Scanned repositories")) || !listing.includes("Second repo")) throw Error("Repository groups missing or out of order")
if (listing.filter(t=>t==="{repo}").length!==1 || listing.includes("{alias}") || app.count("Repository actions")!==2 || listing.slice(listing.indexOf("Recent repositories"),listing.indexOf("Scanned repositories")).filter(t=>t==="{repo}").length!==1) throw Error("Recent repository is not deduplicated")
await app.keyboard.press("ArrowDown")
await app.keyboard.press("ArrowUp")
await app.keyboard.press("Enter")
await app.waitUntil(()=>!app.texts().includes("Switch repository"))
await app.wait(220)
await app.press("Include work:base")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 included")))
await app.type("Draft","Hook verification")
await app.press("Commit changes")
await app.waitUntil(()=>app.texts().includes("Commit succeeded"))
await app.press("Settings")
await app.press("Absolute")
await app.waitUntil(()=>app.texts().some(t=>t.length===19 && t[4]==="-" && t[16]===":"))
await app.press("Appearance")
await app.press("Restore defaults")
await app.press("General")
await app.press("中文")
await app.press("Close")
// 窄窗口会省略历史标题及日期列。宽屏先核对列，再回到窄窗口检查详情。
await app.setViewport(1200,720)
await app.waitUntil(()=>app.texts().includes("历史") && app.texts().includes("变更"))
await app.waitUntil(()=>app.texts().some(t=>t.length===19 && t[4]==="-" && t[7]==="-" && t[10]===" " && t[13]===":" && t[16]===":"))
await app.setViewport(760,480)
await app.press("Hook verification")
await app.waitFor("Compare revision")
await app.waitFor("Go to HEAD")
await app.waitUntil(()=>!app.layout("id:containing-branches") && app.texts().includes("变更文件"))
await app.screenshot("files.local/shots/history-zh.png")
"""
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],input=steps,text=True,env=env,check=True)
    assert git("log","-1","--format=%s")=="Hook verification"
    assert len((root/"git-log").read_text().splitlines())>2
