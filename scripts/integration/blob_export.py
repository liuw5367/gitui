"""用隔离的临时仓库核对原始字节、只读副本和重名保护。"""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import ROOT, GIT, TEMP

script = (ROOT/"src/git/exportBlob.ts").read_text().split("`")[1]
with tempfile.TemporaryDirectory(dir=TEMP) as root:
    repo=Path(root)
    env=dict(os.environ,TMPDIR=root+"/",GIT_CONFIG_GLOBAL="/dev/null",GIT_CONFIG_NOSYSTEM="1")
    subprocess.run(["git","init","-q"],cwd=root,env=env,check=True)
    data=bytes(range(256))*1024
    oid=subprocess.check_output(["git","hash-object","-w","--stdin"],input=data,cwd=root,env=env).decode().strip()
    name="原件 file.bin"
    (repo/name).write_bytes(b"changed")
    def export(dest):
        return subprocess.run(["osascript","-l","JavaScript","-e",script,root,oid,GIT,name,dest],
                              capture_output=True,text=True,env=env)
    target=repo/"result"
    saved=export(str(target))
    assert saved.returncode==0 and target.read_bytes()==data,saved.stderr
    conflict=export(str(repo/name))
    assert conflict.returncode==1 and (repo/name).read_bytes()==b"changed",conflict
    opened=export("")
    assert opened.returncode==0,opened.stderr
    copy=Path(json.loads(opened.stdout))
    assert copy.read_bytes()==data and copy.stat().st_mode & 0o222==0
    # 系统可能忽略 TMPDIR，只清理本次导出的专用子目录。
    assert copy.name==name and copy.parent.name.startswith("gitui-")
    copy.unlink()
    copy.parent.rmdir()
