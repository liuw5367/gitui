"""为 NSH 探针创建一次性仓库，并将写权限限制在该目录。"""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import sys

app = Path(__file__).resolve().parent
sandbox = tempfile.TemporaryDirectory(prefix="gitui-probe-", dir="/private/tmp")
root = Path(sandbox.name)
print(root, flush=True)
repo = root / "repo"
repo.mkdir()


def git(*args):
    subprocess.run(["git", *args], cwd=repo, check=True)


git("init", "-q", "-b", "main")
git("config", "user.name", "Probe")
git("config", "user.email", "probe@example.invalid")
git("config", "commit.gpgsign", "false")
git("config", "core.hooksPath", ".git/hooks")
(repo / ".git/hooks").mkdir(exist_ok=True)
(repo / "bytes").write_bytes(bytes(range(256)))
(repo / "large").write_bytes(os.urandom(4 * 1024 * 1024))
git("add", "bytes", "large")
(root / "message").write_bytes(b"x" * (9 * 1024 * 1024) + b"\n")
git("commit", "-q", "-F", str(root / "message"))
hook = repo / ".git/hooks/pre-commit"
hook.write_text("#!/bin/sh\necho hook-ok > .git/ran\nif [ -S \"$SSH_AUTH_SOCK\" ]; then echo socket > .git/agent; fi\n")
hook.chmod(0o700)
(repo / "-中文 $file\nA").write_text("test")
config = json.loads((app / "nsh.template.json").read_text())
config["capabilities"] = {"clipboard": True, "fs": {"read": [str(root)], "write": [str(root)]},
                          "process": {"execute": ["git"], "env": ["SSH_AUTH_SOCK"]}}
(app / "nsh.json").write_text(json.dumps(config, indent=2) + "\n")
(app / "fixture.ts").write_text(f'export const root = "{root}"\n')

try:
    for args in (["check"], ["test", "--target", "macos"],
                 ["build", "--release", "-o", "dist/build"],
                 ["package", "--target", "macos", "--sign", "-", "-o", "dist/mac"]):
        subprocess.run(["sh", "isolated.sh", *args], cwd=app, check=True)
    subprocess.run(["codesign", "--verify", "--deep", "--strict",
                    "dist/mac/GitUIProbe.app"], cwd=app, check=True)
    print((root / "report.txt").read_text(), flush=True)
    if "--launch" in sys.argv:
        report = root / "report.txt"
        report.unlink()
        subprocess.run(["open", "-n", "-W", "dist/mac/GitUIProbe.app"], cwd=app, check=True)
        result = report.read_text()
        print(result)
        if "FAIL" in result or "PASS nonzero exit" not in result:
            raise RuntimeError("打包应用验证失败")
finally:
    (app / "fixture.ts").unlink(missing_ok=True)
    (app / "nsh.json").unlink(missing_ok=True)
    sandbox.cleanup()
