"""验证本地文件操作，包括防覆盖和操作前重新核对状态。"""
from pathlib import Path
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, ROOT, TEMP

script=(ROOT/"src/git/fileOperation.ts").read_text().split("`")[1]
with tempfile.TemporaryDirectory(dir=TEMP) as root:
    def invoke(path,to,action,kind="file",stamp="",fail=False):
        result=subprocess.run(["osascript","-l","JavaScript","-e",script,root,path,to,action,kind,stamp],
                              capture_output=True,text=True)
        assert result.returncode==(1 if fail else 0),result
        return result.stdout.strip()
    repo=Path(root)
    subprocess.run([GIT,"init","-q"],cwd=repo,check=True)
    path=repo/"a"
    path.write_text("first")
    stamp=invoke("a","","inspect")
    path.write_text("other")
    invoke("a","b","Rename…",stamp=stamp,fail=True)
    assert path.read_text()=="other"
    (repo/"b").write_text("preserve")
    stamp=invoke("a","","inspect")
    invoke("a","b","Rename…",stamp=stamp,fail=True)
    assert (repo/"b").read_text()=="preserve"
    invoke("a","A","Rename…",stamp=stamp)
    assert (repo/"A").read_text()=="other"
    (repo/"link").symlink_to(repo/"A")
    invoke("link","","inspect",fail=True)
    (repo/"nested"/".git").mkdir(parents=True)
    invoke("nested","","inspect","folder",fail=True)
    (repo/"alias").symlink_to(repo/"nested")
    invoke("alias","","inspect","folder",fail=True)
    # 仅验证临时仓库生成的唯一文件，核对内容后立即移回原处。
    sample=repo/(repo.name+"-trash.txt")
    sample.write_text("temporary")
    stamp=invoke(sample.name,"","inspect")
    trashed=Path.home()/".Trash"/sample.name
    assert not trashed.exists()
    try:
        invoke(sample.name,"","Move to Trash…",stamp=stamp)
        assert not sample.exists() and trashed.read_text()=="temporary"
    finally:
        if not sample.exists() and trashed.is_file() and trashed.read_text()=="temporary":
            trashed.rename(sample)
    assert sample.read_text()=="temporary"
