"""原生页面场景共用的临时仓库、隔离环境与测试驱动。"""
from pathlib import Path
import os
import subprocess
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from probe_paths import GIT, NSH, TEMP


ENV = dict(
    os.environ,
    GIT_ALLOW_PROTOCOL="file",
    GIT_CONFIG_GLOBAL="/dev/null",
    GIT_CONFIG_NOSYSTEM="1",
    GIT_AUTHOR_NAME="Test User",
    GIT_COMMITTER_NAME="Test User",
    GIT_AUTHOR_EMAIL="fixture@example.invalid",
    GIT_COMMITTER_EMAIL="fixture@example.invalid",
)


def render(steps, mapping, shots=False):
    """替换仓库路径，并按需保留或移除截图步骤。"""
    for key, value in mapping.items():
        steps = steps.replace(key, str(value))
    lines = []
    for line in steps.splitlines():
        if line.startswith("SHOT "):
            if shots:
                lines.append(f'await app.screenshot(".tmp/shots/{line[5:]}.png")')
            continue
        lines.append(line)
    return "\n".join(lines)


def run_steps(steps, *, timeout=180000, env=None):
    """在独立 NSH 测试存储中打开应用并执行页面步骤。"""
    if ".tmp/shots/" in steps:
        (Path.cwd() / ".tmp" / "shots").mkdir(parents=True, exist_ok=True)
    body = "\n".join("  " + line for line in steps.strip().splitlines())
    with tempfile.NamedTemporaryFile(
        mode="w", dir=".", prefix="gitui-scenario-", suffix=".test.tsx"
    ) as script:
        script.write(
            'import { open, test } from "nsh/test";\n'
            'test("native scenario", async () => {\n'
            '  const app = await open("./tests/DesktopPreview.tsx", '
            '{ platform: "macos", width: 1140, height: 740, storage: {} });\n'
            f"{body}\n"
            f"}}, {timeout});\n"
        )
        script.flush()
        subprocess.run(
            [NSH, "test", "--target", "macos", Path(script.name).name],
            text=True,
            env=env or ENV,
            check=True,
        )


def run_preview(entry, steps, *, env=None):
    """通过 stdin 向指定原生测试入口发送页面步骤。"""
    if ".tmp/shots/" in steps:
        (Path.cwd() / ".tmp" / "shots").mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [NSH, "test", "--target", "macos", entry],
        text=True,
        input=steps,
        env=env or ENV,
        check=True,
    )


class Fixture:
    """在自动清理的临时目录中准备页面场景所需的仓库。"""

    def __init__(
        self,
        *,
        history=False,
        scroll=False,
        huge=False,
        empty=False,
        name="中文 repo",
    ):
        self.history = history
        self.scroll = scroll
        self.huge = huge
        self.empty = empty
        self.name = name
        self.env = ENV

    def __enter__(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="gitui-", dir=TEMP)
        self.folder = Path(self.tmp.name)
        self.repo = self.folder / self.name
        self.repo.mkdir()
        self._build()
        self.file = self.repo / "src/shell/App.tsx"
        return self

    def __exit__(self, *exc):
        self.tmp.cleanup()

    def git(self, *args, cwd=None, env=None, text=True):
        return subprocess.check_output(
            [GIT, *args],
            cwd=cwd or self.repo,
            env=env or self.env,
            text=text,
        )

    def git_strip(self, *args, cwd=None):
        return self.git(*args, cwd=cwd).strip()

    def _build(self):
        repo = self.repo
        git = self.git
        git("init", "-q", "-b", "main")
        git("config", "user.name", "Test User")
        git("config", "user.email", "fixture@example.invalid")
        git("config", "commit.gpgsign", "false")
        git("config", "core.hooksPath", "/dev/null")
        file = repo / "src/shell/App.tsx"
        file.parent.mkdir(parents=True)
        file.write_text("const value = 0;\n")
        if self.history:
            (repo / "unchanged.ts").write_text("const snapshot = 42;")
        (repo / "old.txt").write_text("rename me")
        (repo / "logo.bin").write_bytes(bytes(range(256)))
        if self.scroll:
            sample = repo / "scroll.ts"
            rows = [f"const value{i} = {i};\n" for i in range(300)]
            sample.write_text("".join(rows))
        git("add", ".")
        git("commit", "-qm", "Initial commit")
        git("mv", "old.txt", "新名称.txt")
        git("branch", "feature/test")
        file.write_text("const value = 1;\n")
        git("commit", "-qam", "Update workspace")
        if self.history:
            (repo / "unchanged.ts").write_text("const snapshot = 99;")
        file.write_text("const value = 2;\n")
        git("add", ".")
        file.write_text("const value = 3;\nconst extra = true;\n")
        (repo / "new-file.txt").write_text("untracked\n")
        (repo / "logo.bin").write_bytes(bytes(range(255)))
        (repo / "src/shell/Panel.tsx").write_text("export const Panel = true;")
        if self.scroll:
            for i in range(5, 300, 30):
                rows[i] = f"const value{i} = 999;\n"
            sample.write_text("".join(rows))
        if self.huge:
            self.huge_repo = self._build_huge()
        if self.empty:
            self.empty_repo = self.folder / "empty"
            git("init", "-q", "-b", "main", str(self.empty_repo))

    def _build_huge(self):
        huge = self.folder / "history"
        self.git("init", "-q", "-b", "main", str(huge))

        def generate():
            authors = [
                "Ada <ada@team.invalid>",
                "Ben <ben@team.invalid>",
                "Ada <ada@other.invalid>",
                "Lee <lee@other.invalid>",
            ]
            for i in range(1200):
                title = f"Change {i}"
                author = authors[i % 4]
                yield (
                    f"commit refs/heads/main\n"
                    f"committer {author} {1650000000 + i} +0000\n"
                    f"data {len(title)}\n{title}\n\n"
                )
            yield "done\n"

        subprocess.run(
            [GIT, "fast-import", "--quiet"],
            cwd=huge,
            input="".join(generate()),
            text=True,
            check=True,
        )
        self.git("branch", "older", "HEAD~499", cwd=huge)
        return huge

    def status(self):
        return self.git("--no-optional-locks", "status", "--porcelain", "-z", text=False)

    def index(self):
        return (self.repo / ".git/index").read_bytes()
