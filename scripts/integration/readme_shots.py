"""在临时仓库中生成 README 的浅色和深色原生截图。"""
from pathlib import Path
import shutil
import subprocess
import tempfile

from scenarios.common import ENV, GIT, run_steps
from probe_paths import ROOT


def main():
    try:
        from PIL import Image
    except ImportError:
        raise SystemExit("生成 WebP 截图需要 Pillow，请先安装 Pillow。")

    shots = ROOT / "screenshots"
    temporary_shots = ROOT / ".tmp" / "shots"
    shots.mkdir(exist_ok=True)
    temporary_shots.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="zars-readme-") as temp:
        repo = Path(temp) / "Zars Studio"
        repo.mkdir()

        def git(*args):
            return subprocess.check_output([GIT, *args], cwd=repo, env=ENV)

        def copy(path):
            target = repo / path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / path, target)

        git("init", "-q", "-b", "main")
        git("config", "commit.gpgsign", "false")
        git("config", "core.hooksPath", "/dev/null")
        for path, message in (
            ("src/design/theme.ts", "Define application colors and spacing"),
            ("src/ui/Controls.tsx", "Introduce native workspace controls"),
            ("src/ui/diff/combined.ts", "Render combined code differences"),
            ("src/repository/OutputLog.tsx", "Add Git console output"),
            ("src/repository/Timeline.tsx", "Improve history navigation"),
        ):
            copy(path)
            git("add", ".")
            git("commit", "-qm", message)
        git("branch", "feature/terminal")
        for path in ("src/repository/Workspace.tsx", "src/repository/TerminalPanel.tsx"):
            copy(path)
        git("add", ".")
        git("commit", "-qm", "Add integrated terminal panel")
        # 提交一个布局变更，随后恢复当前源码形成可预览的工作区差异。
        old = (ROOT / "src/repository/Workspace.tsx").read_bytes()
        previous = old.replace(b"height: 1, flexShrink: 0", b"height: 2, flexShrink: 0", 1)
        previous = previous.replace(b"hitSlop={{ top: 3, bottom: 3 }}", b"hitSlop={{ top: 5, bottom: 5 }}", 1)
        (repo / "src/repository/Workspace.tsx").write_bytes(previous)
        git("add", "src/repository/Workspace.tsx")
        git("commit", "-qm", "Refine workspace layout")
        steps = """
await app.setViewport(1140,740)
await app.setColorScheme("light")
await app.type("Repository path", "REPO_PATH")
await app.press("Open")
await app.waitFor("Refine workspace layout")
await app.press("Refine workspace layout")
await app.waitFor("Changed files")
await app.press("Workspace.tsx")
await app.waitFor("Close diff")
await app.wait(700)
await app.screenshot(".tmp/shots/readme-light.png")
await app.setColorScheme("dark")
await app.wait(700)
await app.screenshot(".tmp/shots/readme-dark.png")
""".replace("REPO_PATH", str(repo))
        run_steps(steps, env=ENV)
    for scheme in ("light", "dark"):
        with Image.open(temporary_shots / f"readme-{scheme}.png") as image:
            image.save(shots / f"zars-{scheme}.webp", "WEBP", lossless=True, method=6)


if __name__ == "__main__":
    main()
