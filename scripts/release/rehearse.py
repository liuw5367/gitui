"""隔离构建 macOS 归档和测试更新清单。无需正式签名密钥，不上传、不安装。"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import tarfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import ROOT, TEMP

with tempfile.TemporaryDirectory(prefix="zars-release-", dir=TEMP) as directory:
    root = Path(directory)
    for name in ("src", "licenses", "scripts"):
        shutil.copytree(ROOT/name, root/name)
    shutil.copytree(ROOT/"ext", root/"ext", ignore=shutil.ignore_patterns("target"))
    for name in ("App.tsx","icon.png","theme.json", "nsh.lock","nsh.json","tsconfig.json","LICENSE","THIRD_PARTY_NOTICES.md"):
        shutil.copy(ROOT/name, root/name)
    env = dict(os.environ, GITUI_SIGN_IDENTITY="-")
    def run(*args):
        subprocess.run(args, cwd=root, env=env, check=True, timeout=900)

    config = json.loads((root/"nsh.json").read_text())
    name, version = config["name"], config["version"]
    out = root/".nsh/package"/("v"+version)
    run("bash","scripts/release/package-release.sh","--archive-only")
    contents = out/(name+".app")/"Contents"
    run("lipo",contents/"MacOS"/name,"-verify_arch","arm64")
    meta = json.loads((contents/"Resources/nsh/app.json").read_text())
    assert all(meta[key] == config[key] for key in ("name","version","id"))
    archive = out/f"{name}-{version}-macos-aarch64.tar.gz"
    with tarfile.open(archive) as package:
        assert package.getmember(name+".app/Contents/MacOS/"+name).size > 0
    # 归档通过后，只替换临时副本中用于签名和旧版探针的公钥。
    run("scripts/nsh.sh","keygen","trial")
    config["updater"]["publicKey"] = (root/"trial.pub").read_text().strip()
    (root/"nsh.json").write_text(json.dumps(config))
    run("scripts/nsh.sh","update-manifest","--key","trial.secret","--base-url",
        "https://example.invalid/releases","-o",out,archive)
    run(sys.executable,"scripts/release/update_probe.py")
