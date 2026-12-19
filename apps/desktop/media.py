"""原生文件预览回归，仅使用独立的临时工作树。"""
import os
from pathlib import Path
import subprocess
import tempfile

os.chdir(Path(__file__).resolve().parent)
env=dict(os.environ,GIT_CONFIG_GLOBAL="/dev/null",GIT_CONFIG_NOSYSTEM="1",GIT_ALLOW_PROTOCOL="")
def git(*args):
    subprocess.run(["/usr/bin/git",*args],cwd=repo,env=env,check=True)

def drive(actions):
    start=f"""
await app.setViewport(1140,740)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("Default Changelist") && app.texts().includes("Seed"))
"""
    subprocess.run(["/opt/homebrew/bin/nsh","test","--target","macos","App.tsx"],
                   input=start+actions,text=True,env=env,check=True)

with tempfile.TemporaryDirectory(dir="/private/tmp",prefix="gitui-media-") as folder:
    repo=Path(folder)
    git("init","-qb","main")
    git("config","user.name","Test")
    git("config","user.email","test@example.com")
    (repo/"run.sh").write_text("echo hello\n")
    (repo/"empty").touch()
    git("add",".")
    git("commit","-qm","Seed")
    (repo/"run.sh").chmod(0o755)
    (repo/"empty").unlink()
    (repo/"blank").touch()
    (repo/"shortcut.png").symlink_to("run.sh")
    drive("""
await app.waitUntil(()=>app.texts().includes("shortcut.png"))
await app.press("run.sh")
await app.waitUntil(()=>app.texts().includes("Mode · 100644 → 100755"))
await app.press("empty")
await app.waitUntil(()=>app.texts().includes("Empty file · deleted"))
await app.press("blank")
await app.waitUntil(()=>app.texts().includes("Empty file · added"))
await app.press("shortcut.png")
await app.waitUntil(()=>app.texts().includes("Symbolic link · target"))
""")
