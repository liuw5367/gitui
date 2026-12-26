"""用 fast-import 生成深历史和大目录树，不为每条测试记录创建工作区文件。"""
from pathlib import Path
import os
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, TEMP

os.chdir(ROOT)
env=dict(os.environ,GIT_CONFIG_GLOBAL="/dev/null",GIT_CONFIG_NOSYSTEM="1",GIT_ALLOW_PROTOCOL="")
count=int(sys.argv[1]) if len(sys.argv)>1 else 10000
size=int(sys.argv[2]) if len(sys.argv)>2 else 20000

with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-large-") as root:
    repo=Path(root)
    def git(*args):
        return subprocess.check_output([GIT,*args],cwd=root,env=env,text=True).strip()
    git("init","-qb","main")
    with subprocess.Popen([GIT,"fast-import","--quiet"],cwd=root,env=env,stdin=subprocess.PIPE,text=True) as proc:
        write=proc.stdin.write
        write("blob\nmark :1\ndata 10\nlarge test\n")
        for i in range(count):
            msg=f"Record {i}"
            write(f"commit refs/heads/main\ncommitter Probe <probe@example.invalid> {1650000000+i} +0000\ndata {len(msg)}\n{msg}\n\n")
        write("commit refs/heads/snapshot\ncommitter Probe <probe@example.invalid> 1760000000 +0000\ndata 8\nBig tree\n")
        for i in range(size):
            write(f"M 100644 :1 lib/group-{i//100}/files/sample-{i}.txt\n")
        write("\ncommit refs/heads/snapshot\ncommitter Probe <probe@example.invalid> 1760000001 +0000\ndata 7\nInspect\n\ndone\n")
        proc.stdin.close()
        assert proc.wait()==0
    assert git("rev-list","--count","main")==str(count)
    assert len(git("ls-tree","-r","--name-only","snapshot").splitlines())==size
    print("Prepared",count,"commits and",size,"files",flush=True)
    steps=f"""
await app.setViewport(1100,720)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Inspect"))
await app.press("Inspect")
await app.waitUntil(() => app.texts().includes("Empty commit"))
await app.keyboard.press("mod+4")
await app.waitUntil(() => app.texts().includes("Repository files"),{{timeout:15000}})
await app.type("Filter files","sample-{size-1}.txt")
await app.waitUntil(() => app.texts().includes("sample-{size-1}.txt"))
await app.press("sample-{size-1}.txt")
await app.waitUntil(() => app.texts().includes("large test"))
await app.press("Close diff")
await app.type("Search commits","Record 0")
await app.waitUntil(() => app.texts().includes("Record 0"),{{timeout:15000}})
"""
    subprocess.run([NSH,"test","--target","macos","tests/DesktopPreview.tsx"],input=steps,env=env,text=True,check=True)
