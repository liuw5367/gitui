"""文件编辑仅在自动清理的临时仓库里运行，任何远程访问均禁用。"""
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


def prepare(case):
    folder = tempfile.TemporaryDirectory(dir=TEMP, prefix="gitui-edit-")
    repo = Path(folder.name)

    def git(*args):
        return subprocess.check_output([GIT, *args], cwd=repo, env=env, text=True).strip()

    def add(name, subject):
        (repo / name).write_text(name + " content " + subject.lower() + "\n")
        git("add", name)
        git("commit", "-qm", subject)

    git("init", "-qb", "main")
    add("例 file.txt", "Seed")
    path = repo / "例 file.txt"
    path.write_text("staged")
    git("add", path.name)
    path.write_text("working")
    (repo / "src" / "deep" / "child").mkdir(parents=True)
    (repo / "src" / "deep" / "child" / "inner.ts").write_text("const nested = true\nconst next = 2;")
    (repo / "nested").mkdir()
    (repo / "nested" / "hidden.txt").write_text("nested content")
    (repo / "empty").touch()
    (repo / "nested" / "picture.png").write_bytes(Path("icon.png").read_bytes())
    blob = repo / "nested" / "zblob.bin"
    blob.write_bytes(b"\0\1\2\3")
    os.chmod(blob, 0o755)
    (repo / "link").symlink_to(path)
    (repo / "nested" / "图 片.png").write_bytes(b"\x89PNG\r\n\x1a\n\0test")
    if case == "save":
        path.write_text("new text")
    if case == "tabs":
        for index in range(80):
            (repo / f"row-{index:02}.txt").touch()
    if case == "guard-save":
        path.write_text("new text")
    Path("files.local/shots").mkdir(parents=True, exist_ok=True)

    def drive(actions, ready="id:changes-clean"):
        start = f"""
await app.setViewport(1100,720)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Seed") && app.count("{ready}") > 0)
await app.wait(300)
"""
        subprocess.run([NSH, "test", "--target", "macos", "tests/DesktopPreview.tsx"],
                       text=True, input=start + actions, env=env, check=True)

    return folder, repo, path, git, drive


BASICS = """
await app.press("Files")
await app.waitUntil(()=>app.texts().includes("empty") && app.count("nested")>0)
await app.waitFor("Resize sidebar")
await app.keyboard.press("mod+1")
if(app.count("Resize sidebar"))throw Error("Sidebar did not hide")
await app.keyboard.press("mod+1")
await app.waitFor("Resize sidebar")
if(!app.count("id:history-list")||app.count("id:editor-surface"))throw Error("Files should keep History until a file is opened")
await app.rightClick("id:files-tree >> 例 file.txt")
await app.waitUntil(()=>!!app.menu()?.length)
const treeMenu=app.menu().map(item=>item.label)
if(treeMenu.includes("Open"))throw Error("Redundant Open in file tree: "+JSON.stringify(treeMenu))
for (const expected of ["Open With > Open with default app","Open With > Open With…","Copy > File Name","Copy > Relative Path","Copy > Absolute Path","Reveal in Finder"]) {
  if(!treeMenu.includes(expected))throw Error("Missing file tree menu item "+expected+": "+JSON.stringify(treeMenu))
}
if(treeMenu.at(-1)!=="Move to Trash…")throw Error("Trash must stay last in file tree: "+JSON.stringify(treeMenu))
await app.closeMenu()
await app.wait(200)
if (app.count("hidden.txt")) throw Error("Editor expanded nested folder by default")
await app.waitFor("src")
if(!app.count("id:segment-count >> 8"))throw Error("Duplicate staged and unstaged path")
if(app.count("deep")||app.count("inner.ts"))throw Error("Merged root directory")
await app.screenshot("files.local/shots/editor-root.png")
if(!app.layout("id:folder-changes:nested/") || !app.layout("id:folder-changes:src/")) throw Error("Missing folder change summaries")
await app.keyboard.press("mod+p")
await app.type("Find file by name","sdchints:2")
await app.waitFor("Open src/deep/child/inner.ts")
await app.keyboard.press("Enter")
await app.waitFor("Tab src/deep/child/inner.ts")
await app.waitFor("id:editor-selected:src/deep/child/inner.ts")
await app.waitFor("Ln 2, Col 1")
await app.keyboard.press("mod+p")
await app.type("Find file by name","inner.ts:1")
await app.keyboard.press("Enter")
await app.waitFor("Ln 1, Col 1")
await app.press("Close tab src/deep/child/inner.ts")
await app.press("src")
await app.press("nested")
await app.waitFor("id:files-tree >> hidden.txt")
await app.keyboard.press("ArrowLeft")
await app.waitUntil(()=>!app.count("id:files-tree >> hidden.txt"))
await app.keyboard.press("ArrowRight")
await app.waitFor("id:files-tree >> hidden.txt")
await app.keyboard.press("ArrowRight")
await app.waitFor("Tab nested/hidden.txt")
await app.keyboard.press("ArrowLeft")
await app.keyboard.press("Enter")
await app.waitUntil(()=>!app.count("id:files-tree >> hidden.txt"))
await app.keyboard.press("Space")
await app.waitFor("id:files-tree >> hidden.txt")
await app.press("Close tab nested/hidden.txt")
await app.press("picture.png")
await app.waitFor("id:editor-picture")
await app.waitFor("id:editor-status")
await app.waitFor("Reveal in Finder")
await app.waitFor("Open with default app")
if(!app.count("Soft Wrap off")) throw Error("Missing soft wrap toggle for image")
const flush=()=>{
  const area=app.layout("id:editor-content")!, view=app.layout("id:editor-picture")!, status=app.layout("id:editor-status")!
  if(Math.abs(area.x-view.x)>1||Math.abs(area.width-view.width)>1) throw Error("Image preview has outer padding: "+JSON.stringify({area,view}))
  if(Math.abs(view.y+view.height-status.y)>1||Math.abs(area.width-status.width)>1) throw Error("Image preview does not meet status bar: "+JSON.stringify({area,view,status}))
}
flush()
await app.waitUntil(()=>app.texts().some(t=>/^PNG · [0-9]+ × [0-9]+ · /.test(t)))
await app.press("Actual size")
await app.waitFor("100%")
await app.press("Fit")
await app.waitFor("Auto")
await app.screenshot("files.local/shots/editor-image.png")
await app.press("图 片.png")
await app.waitFor("Image dimensions exceed preview limit")
await app.waitFor("PNG · 13 B")
await app.setViewport(760,480)
await app.wait(250)
flush()
if(app.count("File contents"))throw Error("Text editor visible for image")
await app.press("zblob.bin")
await app.waitFor("id:editor-unsupported")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("Binary file · 4 B · Executable")))
if(app.texts().some(t=>t.includes("755")))throw Error("Raw permissions shown")
const area=app.layout("id:editor-placeholder")!, card=app.layout("id:editor-unsupported")!
if(Math.abs(area.x+area.width/2-card.x-card.width/2)>2||Math.abs(area.y+area.height/2-card.y-card.height/2)>2||app.count("File contents"))throw Error("Binary preview layout")
await app.screenshot("files.local/shots/editor-binary.png")
await app.setViewport(1100,720)
await app.press("例 file.txt")
await app.waitFor("File contents")
await app.press("Soft Wrap off")
await app.waitFor("Soft Wrap on")
await app.press("Soft Wrap on")
await app.waitFor("Soft Wrap off")
await app.waitFor("Reveal in Finder")
await app.waitFor("Open with default app")
await app.press("Line blame")
await app.waitFor("Uncommitted line")
await app.press("Line blame")
await app.wait(450)
await app.clear("File contents")
await app.type("File contents","old text")
await app.press("Find text")
await app.type("Find text","old")
await app.waitUntil(()=>app.texts().some(text=>text.endsWith(" / 1")))
await app.press("Next match")
await app.type("Replace with","new")
await app.wait(200)
await app.screenshot("files.local/shots/editor-search.png")
await app.press("Replace all")
await app.waitUntil(()=>app.texts().includes("new text"))
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Close search") && !!app.count("File contents"))
await app.press("Compare with Saved")
await app.waitFor("Draft diff")
await app.wait(250)
await app.screenshot("files.local/shots/editor-preview.png")
await app.press("Back to editor")
await app.waitFor("File contents")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("Draft ·")))
await app.press("empty")
await app.wait(400)
await app.press("Tab 例 file.txt")
await app.waitFor("id:editor-selected:例 file.txt")
if(app.count("id:editor-selected:empty")) throw Error("Previous selection retained")
await app.waitUntil(()=>app.texts().some(t=>t.startsWith("Draft ·")))
for (const [width,height] of [[1100,720],[760,480]]) {
  await app.setViewport(width,height)
  const area=app.layout("id:editor-content")!, tabs=app.layout("id:editor-tabs")!, body=app.layout("id:editor-body")!
  if(Math.abs(area.x-tabs.x)>1 || Math.abs(area.x-body.x)>1 || Math.abs(tabs.y+tabs.height-body.y)>1 || Math.abs(area.width-body.width)>1) throw Error("Editor content has outer padding: "+JSON.stringify({area,tabs,body}))
  const a=app.layout("id:editor-tab:例 file.txt")!, b=app.layout("id:editor-tab:empty")!
  if(Math.abs(a.x+a.width-b.x)>1) throw Error("Tabs have a gap")
}
await app.screenshot("files.local/shots/editor-flush.png")
await app.setViewport(1100,720)
await app.press("Close tab empty")
if(app.count("Tab empty"))throw Error("Tab did not close")
await app.press("Save")
await app.waitUntil(()=>app.texts().includes("Saved to working tree"))
await app.press("Close editor")
"""

SAVE = """
await app.press("Files")
await app.waitFor("id:files-tree >> 例 file.txt")
await app.rightClick("id:files-tree >> 例 file.txt")
await app.chooseMenuItem("Annotate with Git Blame")
await app.waitFor("Line commit 1")
await app.press("Close versions")
await app.press("Files")
await app.waitFor("id:files-tree >> nested")
await app.press("id:files-tree >> nested")
await app.rightClick("id:files-tree >> hidden.txt")
await app.chooseMenuItem("Show in Changes")
await app.waitFor("id:editor-selected:nested/hidden.txt")
await app.press("Files")
await app.waitFor("id:files-tree >> hidden.txt")
await app.press("empty")
await app.wait(400)
await app.waitFor("Tab empty")
await app.clear("File contents")
await app.type("File contents","hello")
await app.waitUntil(()=>app.value("File contents")==="hello")
await app.press("Save")
await app.waitUntil(()=>app.texts().includes("Saved to working tree"))
await app.press("link")
await app.waitUntil(()=>app.texts().some(t=>t.includes("regular file")))
"""

TABS = """
await app.press("Files")
await app.setViewport(760,480)
for (const name of ["row-79.txt","row-00.txt"]) {
  await app.press("Quick open")
  await app.type("Find file by name",name)
  await app.waitFor("Open "+name)
  await app.keyboard.press("Enter")
  await app.waitFor("Tab "+name)
}
await app.type("id:files-tree >> Filter files","row-00")
await app.press("Tab row-79.txt")
await app.waitUntil(()=>{
  const row=app.layout("id:editor-selected:row-79.txt")
  return !!row && row.y>70 && row.y+row.height<=480
})
await app.press("Reload")
await app.waitFor("File contents")
const tabVisible=(name)=>{
  const bar=app.layout("id:editor-tabs"), tab=app.layout("id:editor-tab:"+name)
  return !!bar && !!tab && tab.x>=bar.x-1 && tab.x+tab.width<=bar.x+bar.width+1
}
for (const name of ["row-01.txt","row-02.txt","row-03.txt","row-04.txt","row-05.txt"]) {
  await app.press("Quick open")
  await app.type("Find file by name",name)
  await app.waitFor("Open "+name)
  await app.keyboard.press("Enter")
  await app.waitFor("Tab "+name)
  await app.waitUntil(()=>tabVisible(name))
}
await app.screenshot("files.local/shots/editor-tabs.png")
await app.press("Quick open")
await app.type("Find file by name","row-79.txt")
await app.waitFor("Open row-79.txt")
await app.keyboard.press("Enter")
await app.waitUntil(()=>tabVisible("row-79.txt"))
await app.rightClick("Tab row-79.txt")
await app.waitUntil(()=>!!app.menu()?.length)
const tabMenu=app.menu().map(item=>item.label)
if(tabMenu[0]!=="Close"||tabMenu.includes("Move to Trash…")||tabMenu.includes("Reveal in Files"))throw Error("Tab menu order: "+JSON.stringify(tabMenu))
for (const expected of ["Copy > File Name","Open With > Open with default app"]) {
  if(!tabMenu.includes(expected))throw Error("Missing tab menu item "+expected+": "+JSON.stringify(tabMenu))
}
for (const removed of ["Open","Rename…","Duplicate…","Open in Terminal"]) {
  if(tabMenu.includes(removed))throw Error("Unexpected tab menu item "+removed+": "+JSON.stringify(tabMenu))
}
await app.chooseMenuItem("Close right")
await app.waitUntil(()=>!app.count("Tab row-00.txt") && !app.count("Tab row-05.txt"))
for (const name of ["row-00.txt","row-01.txt","row-02.txt"]) {
  await app.press("Quick open")
  await app.type("Find file by name",name)
  await app.waitFor("Open "+name)
  await app.keyboard.press("Enter")
  await app.waitFor("Tab "+name)
}
await app.waitUntil(()=>tabVisible("row-01.txt"))
await app.rightClick("id:editor-tab:row-01.txt")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Close left")
await app.waitUntil(()=>!app.count("Tab row-79.txt") && !app.count("Tab row-00.txt"))
if(!app.count("Tab row-01.txt") || !app.count("Tab row-02.txt")) throw Error("Close left removed surviving tabs")
await app.press("Quick open")
await app.type("Find file by name","row-03.txt")
await app.waitFor("Open row-03.txt")
await app.keyboard.press("Enter")
await app.waitFor("Tab row-03.txt")
await app.waitUntil(()=>tabVisible("row-01.txt"))
await app.rightClick("id:editor-tab:row-01.txt")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Close others")
await app.waitUntil(()=>app.count("Tab row-01.txt")===1 && !app.count("Tab row-02.txt") && !app.count("Tab row-03.txt"))
await app.waitFor("id:editor-selected:row-01.txt")
await app.press("Quick open")
await app.type("Find file by name","row-02.txt")
await app.waitFor("Open row-02.txt")
await app.keyboard.press("Enter")
await app.waitFor("Tab row-02.txt")
await app.keyboard.press("ctrl+tab")
await app.waitFor("id:editor-selected:row-01.txt")
await app.waitUntil(()=>tabVisible("row-01.txt"))
await app.rightClick("id:editor-tab:row-01.txt")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Close all")
await app.waitUntil(()=>!app.count("Tab row-01.txt") && !app.count("Tab row-02.txt"))
await app.waitUntil(()=>!app.count("id:editor-surface") && !!app.count("id:history-list") && !!app.count("id:files-tree"))
await app.press("Quick open")
await app.type("Find file by name","row-79.txt")
await app.waitFor("Open row-79.txt")
await app.keyboard.press("Enter")
await app.waitFor("Tab row-79.txt")
await app.waitUntil(()=>tabVisible("row-79.txt"))
await app.rightClick("id:editor-tab:row-79.txt")
await app.waitUntil(()=>!!app.menu()?.length)
await app.chooseMenuItem("Close")
await app.waitUntil(()=>!app.count("Tab row-79.txt"))
await app.waitUntil(()=>!app.count("id:editor-surface") && !!app.count("id:history-list") && !!app.count("id:files-tree"))
await app.keyboard.press("mod+shift+t")
await app.waitFor("Tab row-79.txt")
"""


def basics():
    folder, repo, path, git, drive = prepare("basics")
    try:
        drive(BASICS, "Changes")
        assert path.read_text() == "new text" and git("show", ":" + path.name) == "staged"
    finally:
        folder.cleanup()


def save():
    folder, repo, path, git, drive = prepare("save")
    try:
        drive(SAVE, "Changes")
        assert (repo / "empty").read_text() == "hello" and path.read_text() == "new text", (
            (repo / "empty").read_text(),
            path.read_text(),
        )
    finally:
        folder.cleanup()


def tabs():
    folder, repo, path, git, drive = prepare("tabs")
    try:
        drive(TABS, "Changes")
    finally:
        folder.cleanup()


DRAFT_GUARD = """
await app.press("Files")
await app.waitFor("id:files-tree")
await app.press("empty")
await app.waitFor("Tab empty")
await app.wait(400)
await app.clear("File contents")
await app.type("File contents","x")
await app.waitUntil(()=>app.value("File contents")==="x")
await app.press("Changes")
await app.waitFor("Seed")
if(app.count("id:editor-draft-guard")||app.count("id:editor-surface"))throw Error("Switching panels should suspend the editor")
await app.press("Seed")
await app.waitFor("Close commit details")
const tabNames=(node)=>[...(node.role==="tab"?[node.name]:[]),...(node.children||[]).flatMap(tabNames)];
if(!tabNames(app.accessibility()).includes("Files") || tabNames(app.accessibility()).includes("Commit"))throw Error("Workspace navigation changed")
await app.press("Close commit details")
await app.waitFor("Tab empty")
await app.waitUntil(()=>app.value("File contents")==="x")
await app.press("Branches")
await app.press("Seed")
await app.waitFor("Close commit details")
await app.keyboard.press("Escape")
await app.waitFor("Files")
if(app.count("id:files-tree")||app.count("Close commit details"))throw Error("Escape should return to Branches")
await app.press("Files")
await app.waitFor("Tab empty")
await app.waitUntil(()=>app.value("File contents")==="x")
await app.press("Close editor")
await app.waitFor("id:editor-draft-guard")
await app.waitFor("Save changes before closing?")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("id:editor-draft-guard"))
if(!app.count("id:editor-surface")) throw Error("Editor closed after cancel")
if(app.value("File contents")!=="x") throw Error("Draft lost after cancel")
await app.press("Close editor")
await app.waitFor("id:editor-draft-guard")
await app.press("Discard changes")
await app.waitUntil(()=>!app.count("id:editor-surface"))
await app.waitFor("Changes")
await app.press("Files")
await app.waitFor("id:files-tree")
await app.press("empty")
await app.waitFor("Tab empty")
await app.wait(400)
await app.clear("File contents")
await app.type("File contents","y")
await app.waitUntil(()=>app.value("File contents")==="y")
await app.window("main").pressClose()
await app.waitFor("id:draft-guard")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("id:draft-guard"))
await app.window("main").pressClose()
await app.waitFor("id:draft-guard")
// 保留独立窗口，避免主窗口关闭后测试驱动随进程一起退出。
await app.keyboard.press("mod+shift+d")
await app.waitUntil(()=>app.windowIds().includes("gallery"))
await app.press("Discard changes")
await app.waitUntil(()=>!app.windowIds().includes("main"))
if(!app.windowIds().includes("gallery"))throw Error("Gallery closed with the workspace")
"""

DRAFT_GUARD_SAVE = """
await app.press("Files")
await app.waitFor("id:files-tree")
await app.press("empty")
await app.waitFor("Tab empty")
await app.wait(400)
await app.clear("File contents")
await app.type("File contents","z")
await app.waitUntil(()=>app.value("File contents")==="z")
await app.press("Close editor")
await app.waitFor("id:editor-draft-guard")
await app.press("Save all")
await app.waitUntil(()=>!app.count("id:editor-draft-guard") && !app.count("id:editor-surface"))
await app.waitFor("Changes")
await app.wait(400)
"""

DRAFT_GUARD_TAB = """
await app.press("Files")
await app.waitFor("id:files-tree")
await app.press("empty")
await app.waitFor("Tab empty")
await app.wait(400)
await app.clear("File contents")
await app.type("File contents","t")
await app.waitUntil(()=>app.value("File contents")==="t")
await app.press("Close tab empty")
await app.waitFor("id:editor-draft-guard")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("id:editor-draft-guard"))
if(!app.count("Tab empty")) throw Error("Tab closed after cancel")
await app.press("Close tab empty")
await app.waitFor("id:editor-draft-guard")
await app.press("Save all")
await app.waitUntil(()=>!app.count("id:editor-draft-guard") && !app.count("Tab empty"))
await app.waitUntil(()=>!app.count("id:editor-surface") && !!app.count("id:history-list") && !!app.count("id:files-tree"))
"""


def guard():
    folder, repo, path, git, drive = prepare("guard")
    try:
        drive(DRAFT_GUARD, "Changes")
        assert (repo / "empty").read_text() == "", (repo / "empty").read_text()
    finally:
        folder.cleanup()


def guard_save():
    folder, repo, path, git, drive = prepare("guard-save")
    try:
        drive(DRAFT_GUARD_SAVE, "Changes")
        assert (repo / "empty").read_text() == "z", (repo / "empty").read_text()
        assert path.read_text() == "new text"
    finally:
        folder.cleanup()


def guard_tab():
    folder, repo, path, git, drive = prepare("guard-tab")
    try:
        drive(DRAFT_GUARD_TAB, "Changes")
        assert (repo / "empty").read_text() == "t", (repo / "empty").read_text()
    finally:
        folder.cleanup()


def blame():
    folder, repo, path, git, drive = prepare("blame")
    try:
        git("restore", "--staged", "--worktree", path.name)
        git("mv",path.name,"renamed.txt")
        git("commit","-qm","Rename file")
        original=(repo/"renamed.txt").read_text()
        status=git("status","--porcelain")
        drive("""
await app.press("Files")
await app.waitFor("id:files-tree >> renamed.txt")
await app.rightClick("id:files-tree >> renamed.txt")
await app.chooseMenuItem("Annotate with Git Blame")
await app.waitFor("Blame code")
if (!app.count("id:files-tree >> renamed.txt")) throw Error("Blame switched away from Files")
await app.press("Close versions")
await app.waitFor("id:files-tree >> renamed.txt")
await app.press("id:files-tree >> renamed.txt")
await app.waitFor("File contents")
await app.keyboard.press("mod+shift+a")
await app.waitFor("Find Action")
await app.type("Find Action","Annotate with Git Blame")
await app.keyboard.press("Enter")
await app.waitFor("Blame code")
if (!app.count("id:files-tree >> renamed.txt")) throw Error("Editor blame switched away from Files")
await app.press("Close versions")
await app.waitFor("Tab renamed.txt")
await app.waitFor("File contents")
await app.press("Line blame")
await app.waitFor("Show line commit")
await app.waitUntil(()=>app.texts().some(t=>t.includes(" · ") && t.includes("Seed") && t.includes(String(new Date().getFullYear()))))
await app.rightClick("id:files-tree >> renamed.txt")
await app.chooseMenuItem("Show File History")
await app.waitFor("Exit file history")
await app.waitFor("Seed")
await app.press("Exit file history")
await app.waitFor("Tab renamed.txt")
await app.waitFor("Show line commit")
await app.press("Show line commit")
await app.waitFor("Changed files")
await app.waitFor("例 file.txt")
await app.press("History back")
await app.waitFor("Tab renamed.txt")
await app.waitFor("Show line commit")
await app.press("History forward")
await app.waitFor("Changed files")
await app.waitFor("例 file.txt")
""","Changes")
        assert (repo/"renamed.txt").read_text()==original and git("status","--porcelain")==status
    finally:
        folder.cleanup()


def markdown():
    folder, repo, path, git, drive = prepare("markdown")
    try:
        (repo/"shape.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="32"><circle cx="16" cy="16" r="12" fill="blue"/></svg>')
        doc=repo/"Readme.md"
        (repo/"long.md").write_text("".join(f"## Title {i}\n\nParagraph {i}\n\n" for i in range(120)))
        for i in range(10):
            (repo/f"document-{i}.md").write_text(f"# Document {i}\n")
        drive("""
await app.setViewport(1280,720)
await app.press("Files")
await app.press("long.md")
await app.waitFor("File contents")
await app.press("Split")
await app.waitFor("id:markdown-body")
await app.wait(400)
const top = app.layout("id:markdown-body")!.y
await app.keyboard.press("PageDown")
await app.wait(180)
await app.keyboard.press("PageDown")
await app.wait(600)
if(app.layout("id:markdown-body")!.y >= top-50) throw Error("Scroll did not follow "+JSON.stringify([top,app.layout("id:markdown-body"),app.texts().slice(-8)]))
await app.waitUntil(()=>app.layout("id:markdown-body")!.y < top-50)
await app.wait(300)
const moved = app.layout("id:markdown-body")!.y
await app.wait(400)
if(Math.abs(app.layout("id:markdown-body")!.y-moved)>2) throw Error("Split scroll bounced")
await app.scroll("id:markdown-preview",-200)
await app.waitUntil(()=>app.layout("id:markdown-body")!.y > moved+20)
await app.setViewport(760,500)
await app.waitUntil(()=>!app.count("Resize document preview"))
await app.waitFor("File contents")
await app.setViewport(1280,720)
await app.waitFor("Resize document preview")
for (const name of ["document-0.md","document-1.md","document-2.md","document-3.md","document-4.md","document-5.md","document-6.md","document-7.md","document-8.md","document-9.md","document-0.md"]) {
  await app.press("Quick open")
  await app.type("Find file by name",name)
  await app.waitFor("Open "+name)
  await app.keyboard.press("Enter")
  await app.waitUntil(()=>{
    const viewport=app.layout("id:editor-tab-viewport"), tab=app.layout("id:editor-tab:"+name), code=app.layout("Code")
    return !!viewport && !!tab && !!code && tab.x>=viewport.x-1 && tab.x+tab.width<=viewport.x+viewport.width+1 && viewport.x+viewport.width<=code.x+1
  })
}
""","Changes")
        doc.write_text("# Native reader\n\n| A | B |\n|---|---|\n| a | b |\n")
        drive("""
await app.setViewport(1350,780)
await app.press("Files")
await app.press("shape.svg")
await app.waitFor("File contents")
await app.press("Preview")
await app.waitFor("SVG · 60 × 32")
await app.wait(250)
if(app.count("Cannot display image"))throw Error("SVG failed")
if(app.count("Fit")!==0||app.count("Actual size")!==1)throw Error("SVG preview duplicated controls")
await app.press("Actual size")
await app.waitFor("100%")
await app.waitFor("Fit")
await app.press("Fit")
await app.waitFor("Auto")
if(!app.count("id:editor-status"))throw Error("SVG preview missing status bar")
await app.press("Readme.md")
await app.waitFor("File contents")
if(app.count("id:markdown-preview"))throw Error("Unexpected initial preview")
await app.waitFor("Split")
await app.press("Split")
await app.waitFor("Resize document preview")
const divider = app.layout("Resize document preview")!.x
await app.drag("Resize document preview",{x:55})
await app.waitUntil(()=>app.layout("Resize document preview")!.x > divider+25)
await app.waitFor("id:markdown-preview")
await app.waitFor("File contents")
await app.clear("File contents")
await app.type("File contents","# Live draft")
await app.wait(500)
await app.screenshot("files.local/shots/markdown-split.png")
await app.press("Preview")
await app.waitFor("id:markdown-preview")
if(app.count("File contents"))throw Error("Preview still editing")
await app.press("Code")
await app.waitUntil(()=>app.value("File contents")==="# Live draft")
await app.keyboard.press("mod+z")
await app.waitUntil(()=>app.value("File contents")!=="# Live draft")
await app.keyboard.press("mod+shift+z")
await app.waitUntil(()=>app.value("File contents")==="# Live draft")
await app.press("Compare with Saved")
await app.waitFor("Draft diff")
await app.press("Back to editor")
await app.waitFor("File contents")
await app.press("Preview")
await app.press("Tab shape.svg")
await app.waitFor("SVG · 60 × 32")
await app.press("Tab Readme.md")
await app.waitFor("id:markdown-preview")
if(app.count("File contents")) throw Error("Preview mode lost after switching tabs")
""","Changes")
        assert doc.read_text().startswith("# Native reader")
        git("add",doc.name)
        git("commit","-qm","Docs","--",doc.name)
        doc.write_text("# Updated reader\n\n| A | B |\n|---|---|\n| a | b |\n")
        drive("""
await app.press("Readme.md")
await app.waitFor("Rendered preview")
const preview = app.layout("Rendered preview")
const wrap = app.layout("Soft Wrap off") || app.layout("Soft Wrap on")
if (!preview || !wrap || wrap.x < preview.x + preview.width || wrap.x - preview.x - preview.width > 12) throw Error("Preview must be immediately left of soft wrap: "+JSON.stringify({preview,wrap}))
await app.press("Rendered preview")
await app.waitUntil(()=>app.count("id:markdown-preview")===2)
const activePreview = app.layout("Rendered preview")
const history = app.layout("Show File History")
if (!activePreview || !history || history.x < activePreview.x + activePreview.width || history.x - activePreview.x - activePreview.width > 12) throw Error("Active preview must be immediately left of file history: "+JSON.stringify({activePreview,history}))
const header = app.layout("id:rendered-source-header >> nth=0")
const secondHeader = app.layout("id:rendered-source-header >> nth=1")
if (!header || header.height > 26) throw Error("Rendered source header is too tall: "+JSON.stringify(header))
if (!secondHeader || secondHeader.x - header.x - header.width > 1) throw Error("Rendered panes must meet at the divider: "+JSON.stringify({header,secondHeader}))
await app.waitFor("Native reader")
await app.waitFor("Updated reader")
await app.press("Rendered preview")
await app.waitFor("Find in Changes")
await app.press("Docs")
await app.press("id:repository-tree-toggle")
await app.waitFor("Repository files")
await app.press("Readme.md")
await app.waitFor("id:markdown-preview")
await app.waitFor("Native reader")
if(app.count("Updated reader")) throw Error("Snapshot loaded working tree")
await app.press("Split")
await app.waitFor("id:markdown-preview")
await app.press("Code")
await app.waitUntil(()=>!app.count("id:markdown-preview"))
""","Changes")
    finally:
        folder.cleanup()


def manage():
    folder, repo, path, git, drive = prepare("manage")
    try:
        (repo/".gitignore").write_text("ignored/\n")
        (repo/"ignored").mkdir()
        index=git("write-tree")
        drive("""
await app.press("Files")
await app.waitFor("例 file.txt")
await app.press("id:files-tree >> 例 file.txt")
await app.waitFor("Tab 例 file.txt")
await app.rightClick("Tab 例 file.txt")
await app.chooseMenuItem("Compare with HEAD")
await app.waitFor("HEAD → Working Tree")
await app.keyboard.press("Escape")
await app.press("Files")
await app.rightClick("Working tree")
await app.chooseMenuItem("New File…")
await app.waitFor("File name")
await app.type("File name","试 new.txt")
await app.press("Apply")
await app.waitFor("Tab 试 new.txt")
await app.waitFor("File contents")
await app.waitFor("id:files-tree >> 试 new.txt")
await app.rightClick("id:files-tree >> 试 new.txt")
await app.chooseMenuItem("Rename…")
await app.waitFor("File name")
await app.compose("File name","pin")
await app.keyboard.press("Escape")
await app.waitFor("File name")
await app.compose("File name","")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("File name") && !!app.count("Tab 试 new.txt"))
await app.rightClick("id:files-tree >> 试 new.txt")
await app.chooseMenuItem("Rename…")
await app.waitFor("File name")
await app.type("File name","renamed.txt")
await app.keyboard.press("Enter")
await app.waitFor("Tab renamed.txt")
await app.waitFor("File contents")
await app.waitFor("id:files-tree >> renamed.txt")
await app.rightClick("id:files-tree >> renamed.txt")
await app.chooseMenuItem("Duplicate…")
await app.waitFor("File name")
await app.press("Apply")
await app.waitFor("Tab renamed copy.txt")
await app.rightClick("id:files-tree >> renamed copy.txt")
await app.waitUntil(()=>!!app.menu()?.length)
if(app.menu().at(-1).label!=="Move to Trash…") throw Error("Trash must follow tree actions")
await app.chooseMenuItem("Move to Trash…")
await app.waitFor("Move to Trash")
await app.press("Cancel")
await app.rightClick("Working tree")
await app.chooseMenuItem("New Folder…")
await app.waitFor("File name")
await app.type("File name","空目录")
await app.press("Apply")
await app.waitFor("空目录")
if(app.count("ignored"))throw Error("Ignored folder shown")
await app.rightClick("空目录")
await app.chooseMenuItem("New File…")
await app.waitFor("File name")
await app.type("File name","empty.md")
await app.press("Apply")
await app.waitFor("Tab 空目录/empty.md")
""","Changes")
        assert not (repo/"试 new.txt").exists()
        assert (repo/"renamed.txt").is_file() and (repo/"renamed copy.txt").is_file()
        assert git("write-tree")==index
    finally:
        folder.cleanup()


def external(deleted=False):
    import threading
    folder, repo, path, git, drive = prepare("external")
    # 截图作为两个进程间的同步点，确保磁盘修改发生在编辑器已写入草稿之后。
    marker=Path("files.local/shots")/(repo.name+"-draft.png")
    done=threading.Event()
    def change():
        while not done.wait(.02):
            if marker.exists():
                if deleted:
                    path.unlink()
                else:
                    path.write_text("external version")
                return
    worker=threading.Thread(target=change)
    worker.start()
    try:
        drive(f"""
await app.press("Files")
await app.press("例 file.txt")
await app.waitFor("File contents")
await app.clear("File contents")
await app.type("File contents","my draft")
await app.waitUntil(()=>app.value("File contents")==="my draft")
await app.screenshot("{marker}")
await app.wait(350)
await app.keyboard.press("mod+r")
""" + ("""
await app.waitFor("File unavailable on disk")
await app.waitFor("Save As…")
await app.press("Copy draft")
await app.waitUntil(()=>app.clipboard()==="my draft")
await app.press("Retry")
await app.wait(250)
await app.keyboard.press("mod+s")
await app.waitUntil(()=>app.value("File contents")==="my draft")
""" if deleted else """
await app.waitFor("File changed on disk")
await app.press("Compare with Disk")
await app.waitFor("Draft diff")
await app.waitFor("external version")
await app.press("Keep Editor Changes")
await app.waitUntil(()=>app.value("File contents")==="my draft")
await app.press("Save")
await app.waitFor("Saved to working tree")
"""),"Changes")
        assert (not path.exists() if deleted else path.read_text()=="my draft")
        assert git("show",":"+path.name)=="staged"
    finally:
        done.set()
        worker.join()
        marker.unlink(missing_ok=True)
        folder.cleanup()


CASES = {
    "deleted": ("外部删除后保留草稿和暂存区",lambda: external(True)),
    "external": ("外部修改、比较和保留编辑器草稿",external),
    "manage": ("新建、重命名、复制和取消移到废纸篓",manage),
    "markdown": ("原生阅读、分栏和未保存内容",markdown),
    "blame": ("从编辑器跨改名定位行提交并返回", blame),
    "basics": ("目录树、预览、查找替换与保存", basics),
    "save": ("空文件保存与符号链接拒绝", save),
    "tabs": ("大量文件快速打开、标签溢出滚动与批量关闭", tabs),
    "guard": ("关闭编辑页与关窗时取消和放弃未保存草稿", guard),
    "guard-save": ("关闭编辑页时全部保存未保存草稿", guard_save),
    "guard-tab": ("关闭标签时取消和保存未保存草稿", guard_tab),
}


if __name__ == "__main__":
    selected = sys.argv[1:] or list(CASES)
    for name in selected:
        if name not in CASES:
            raise SystemExit(f"未知编辑器用例: {name}\n可选: {' '.join(CASES)}")
        print(f"==> editor {name}: {CASES[name][0]}", flush=True)
        CASES[name][1]()
