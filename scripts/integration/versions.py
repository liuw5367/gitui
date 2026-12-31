"""历史文件操作只在临时工作树执行。"""
from pathlib import Path
import os
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
with tempfile.TemporaryDirectory(dir=TEMP) as root:
    def git(*args):
        return subprocess.check_output([GIT,*args],cwd=root)
    git("init","-qb","main")
    git("config","user.name","Fixture")
    git("config","user.email","fixture@example.invalid")
    git("config","core.hooksPath","/dev/null")
    f=Path(root)/"demo.ts"
    f.write_text("const first = 1;\n")
    (Path(root)/"multi.ts").write_text("".join(f"// number {i}\n" for i in range(1,202)))
    git("add",".")
    git("commit","-qm","Original")
    sha=git("rev-parse","HEAD").decode().strip()
    git("branch","original",sha)
    f.write_text("const second = 2;\n")
    (Path(root)/"multi.ts").write_text("".join(
        f"// revised {i}\n" if 20 <= i <= 35 else f"// number {i}\n"
        for i in range(1,202)))
    git("-c","user.name=Alexandra Montgomery-Smith","commit","-qam","Revision")
    f.write_text("const staged = 3;\n")
    git("add",".")
    f.write_text("const local = 4;\n")
    steps="""
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("Revision"))
await app.waitFor("demo.ts")
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.press("demo.ts")
for (const [mode,from,to] of [
  ["HEAD → Working Tree","const second = 2;","const local = 4;"],
  ["HEAD → Index","const second = 2;","const staged = 3;"],
  ["Index → Working Tree","const staged = 3;","const local = 4;"]
]) {
  await app.press("Compare with")
  await app.chooseMenuItem(mode)
  await app.waitFor("Close versions")
  await app.waitUntil(()=>app.texts().includes(from) && app.texts().includes(to))
  await app.press("Close versions")
}
await app.press("Revision")
await app.waitUntil(()=>app.texts().includes("Changed files"))
await app.press("id:repository-tree-toggle")
await app.waitUntil(()=>app.texts().includes("Repository files"))
await app.rightClick("demo.ts")
await app.chooseMenuItem("Compare with Working Tree")
await app.waitUntil(()=>app.texts().includes("const local = 4;") && app.texts().includes("const second = 2;"))
await app.press("Close versions")
await app.press("demo.ts")
await app.press("File versions")
await app.chooseMenuItem("Compare with Commit…")
await app.waitFor("Commit SHA")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("Commit SHA"))
await app.press("File versions")
await app.chooseMenuItem("Compare with Commit…")
await app.waitFor("Commit SHA")
await app.press("Select revision")
await app.chooseMenuItem("refs/heads/original")
await app.waitUntil(()=>app.value("Commit SHA")==="refs/heads/original")
await app.press("Compare")
await app.waitUntil(()=>app.texts().includes("const first = 1;"))
await app.press("Close versions")
await app.press("File versions")
await app.chooseMenuItem("Compare with Commit…")
await app.waitFor("Commit SHA")
await app.type("Commit SHA","HEAD~1")
await app.press("Compare")
await app.waitUntil(()=>app.texts().includes("const first = 1;"))
await app.press("Close versions")
await app.press("File versions")
await app.chooseMenuItem("Compare with Commit…")
await app.waitFor("Commit SHA")
await app.type("Commit SHA","FIRST")
await app.press("Compare")
await app.waitUntil(()=>app.texts().includes("const first = 1;"))
await app.press("Close versions")
await app.press("File versions")
await app.chooseMenuItem("Annotate with Git Blame")
await app.waitUntil(()=>app.count("Line commit 1")>0 && app.texts().includes("Alexandra Montgomery-Smith") && app.count("Blame code")>0)
await app.press("Close versions")
await app.press("File versions")
await app.chooseMenuItem("Restore File…")
await app.waitUntil(()=>app.texts().includes("const local = 4;"))
await app.press("Restore file")
await app.press("Confirm overwrite")
await app.waitUntil(()=>app.texts().includes("Restore file succeeded"))
await app.rightClick("multi.ts")
await app.chooseMenuItem("Annotate with Git Blame")
await app.waitUntil(()=>app.count("Line commit 1")>0)
function railWidth() {
  const find = nodes => {
    for (const node of nodes) {
      if (node.testID === "blame-rail") return node.frame.width
      const width = find(node.children || [])
      if (width !== undefined) return width
    }
  }
  return find(app.layoutTree())
}
await app.waitUntil(()=>app.texts().includes("Alexandra Montgomery-Smith") && railWidth()>200)
await app.keyboard.press("mod+f")
await app.waitFor("Find text")
await app.type("Find text","revised")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 16")))
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Find text"))
await app.type("Blame line number","202")
if(app.enabled("Go to line"))throw Error("Out of range line")
await app.clear("Blame line number")
await app.type("Blame line number","201")
await app.press("Go to line")
await app.waitUntil(()=>app.texts().includes("Line 201")&&app.count("Line commit 201")>0)
await app.type("Blame line number","1")
await app.press("Go to line")
await app.waitUntil(()=>app.count("Line commit 1")>0 && railWidth()>200)
await app.hover("Blame commit summary")
await app.waitFor("Copy blame SHA")
await app.hover("Close versions")
await app.waitUntil(()=>!app.count("Copy blame SHA"))
await app.type("Blame line number","20")
await app.press("Go to line")
await app.press("Line diff")
await app.waitFor("-// number 20")
await app.waitFor("+// revised 20")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Trace previous version"))
await app.press("Line diff")
await app.waitFor("Trace previous version")
await app.press("Trace previous version")
await app.waitFor("Back in Blame")
await app.waitUntil(()=>app.texts().includes("Line 20")&&app.texts().includes("// number 20"))
await app.press("Back in Blame")
await app.waitUntil(()=>app.texts().includes("Line 20")&&app.texts().includes("// revised 20")&&railWidth()>200)
const wide = railWidth()
await app.scroll("id:blame-rail", 4200)
await app.waitUntil(()=>app.count("Line commit 201")>0 && railWidth()<wide-40)
await app.press("Line commit 201")
// 先定位追溯行所属文件，再核对同一提交的另一个文件。
await app.waitUntil(()=>app.texts().includes("Changed files")&&app.texts().includes("// number 1")&&app.texts().filter(t=>t==="multi.ts").length===2)
await app.press("demo.ts")
await app.waitUntil(()=>app.texts().includes("Changed files") && app.texts().includes("const first = 1;"))
"""
    # 将长文件追溯独立运行，避免和历史比较共用单场景时限。
    start,rest=steps.split('await app.rightClick("multi.ts")',1)
    trace=steps.split('await app.waitFor("demo.ts")')[0]+ 'await app.press("Revision")\nawait app.waitUntil(()=>app.texts().includes("Changed files"))\nawait app.rightClick("multi.ts")'+rest
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],input=trace.replace("ROOT",root),text=True,check=True)
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],input=start.replace("ROOT",root).replace("FIRST",sha[:8]),text=True,check=True)
    assert f.read_bytes()==b"const second = 2;\n"
    assert git("show",":demo.ts")==b"const staged = 3;\n"
    # 重新打开，核对覆盖后的短期撤销只恢复工作区。
    f.write_text("const local = 4;\n")
    undo=steps.split('await app.rightClick("multi.ts")')[0]+"""
await app.waitFor("Refresh")
await app.press("Undo")
await app.waitUntil(()=>app.texts().includes("Undo succeeded"))
"""
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],input=undo.replace("ROOT",root).replace("FIRST",sha[:8]),text=True,check=True)
    assert f.read_bytes()==b"const local = 4;\n"
    assert git("show",":demo.ts")==b"const staged = 3;\n"
