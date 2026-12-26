"""在临时仓库验证大文件的稀疏差异和预览边界。"""
import os
from pathlib import Path
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
env=dict(os.environ,GIT_CONFIG_GLOBAL="/dev/null",GIT_CONFIG_NOSYSTEM="1",GIT_ALLOW_PROTOCOL="")
def git(*args):
    subprocess.run([GIT,*args],cwd=repo,env=env,check=True)

def drive(actions):
    start=f"""
await app.setViewport(1140,740)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("Changes") && app.texts().includes("Seed"))
"""
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],
                   input=start+actions,text=True,env=env,check=True)

with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-diff-") as folder:
    repo=Path(folder)
    git("init","-qb","main")
    git("config","user.name","Test")
    git("config","user.email","test@example.com")
    def populate(changed):
        for name,count,interval in [("many",100000,100),("ten",10000,10000),("huge",100000,100000)]:
            with (repo/(name+".txt")).open("w") as stream:
                for i in range(count):
                    prefix="updated" if changed and i%interval==0 else "row"
                    stream.write(f"{prefix} {i:030d}\n")
        (repo/"min.json").write_text('"'+("x" if changed else "y")*60000+'"')
    populate(False)
    git("add",".")
    git("commit","-qm","Seed")
    populate(True)
    before=(repo/".git/index").read_bytes()
    drive("""
await app.press("many.txt")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 1000")))
await app.press("Next Change")
await app.press("ten.txt")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 1")))
await app.press("Show Full File")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 1")))
await app.waitUntil(()=>app.texts().includes("row 000000000000000000000000000030"))
await app.wait(350)
await app.press("min.json")
await app.waitUntil(()=>app.texts().includes("Line too long to preview"))
await app.press("huge.txt")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 1")))
await app.press("Show Full File")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Too many lines to preview")))
await app.press("Collapse Unchanged Lines")
await app.waitUntil(()=>app.texts().some(t=>t.endsWith(" / 1")))
""")
    assert before==(repo/".git/index").read_bytes()
