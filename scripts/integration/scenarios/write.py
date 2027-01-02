"""写入页面：键盘导航、暂存与变更列表、提交钩子、修订、推送与文件操作。"""
from .common import Fixture, run_steps

START = """
await app.setViewport(1140,740)
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Changes"))
await app.press("Expand all")
"""


def drive(f, actions):
    run_steps(START.replace("REPO", str(f.repo)) + actions, env=f.env)


def make_remote(f):
    remote = f.folder / "local.git"
    f.git("init", "--bare", "-q", str(remote))
    f.git("remote", "add", "origin", str(remote))
    f.git("push", "-q", "-u", "origin", "main")
    return remote


def commit(shots=False):
    """输入快捷键、暂存切换与变更列表提交。"""
    with Fixture() as f:
        drive(
            f,
            """
await app.press("Switch repository")
await app.waitFor("Repository path")
await app.keyboard.press("x")
await app.waitUntil(()=>app.value("Repository path")==="x")
await app.clear("Repository path")
await app.keyboard.press("Enter")
await app.waitUntil(()=>!app.count("Repository path"))
await app.press("Switch branch")
await app.waitFor("Find branch")
await app.keyboard.press("f")
await app.waitUntil(()=>app.value("Find branch")==="f")
await app.clear("Find branch")
await app.press("Switch to main")
await app.waitUntil(()=>!app.count("Find branch"))
await app.press("Staging")
await app.rightClick("src/shell >> nth=0")
await app.chooseMenuItem("Stage · 1")
await app.waitUntil(()=>app.texts().includes("Stage succeeded"))
await app.rightClick("src/shell >> nth=0")
await app.chooseMenuItem("Unstage · 1")
await app.waitUntil(()=>app.texts().includes("Unstage succeeded"))
await app.press("Changelists")
""",
        )
        assert f.file.read_text() == "const value = 3;\nconst extra = true;\n"
        f.file.write_text("const value = 2;\n")
        f.git("add", "--", str(f.file))
        f.file.write_text("const value = 3;\nconst extra = true;\n")
        drive(
            f,
            """
await app.press("Include untracked:new-file.txt")
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("New Changelist…")
await app.waitFor("List name")
await app.type("List name","Local edits")
await app.press("Add")
await app.waitFor("Local edits")
await app.rightClick("new-file.txt")
await app.chooseMenuItem("Move to > Local edits · 1")
await app.waitUntil(() => app.texts().includes("Local edits"))
await app.wait(180)
await app.type("Draft","Only new file")
await app.keyboard.press("Enter")
await app.waitUntil(() => app.value("Draft") === "Only new file" + String.fromCharCode(10))
await app.keyboard.press("mod+enter")
await app.waitUntil(() => app.texts().includes("Commit succeeded") && app.texts().includes("Only new file"))
""",
        )
        assert f.git_strip("show", "--pretty=", "--name-only", "HEAD") == "new-file.txt"
        assert f.git("show", ":src/shell/App.tsx") == "const value = 2;\n"
        assert "extra" in f.file.read_text()
        assert f.git_strip("diff", "--name-only").splitlines() == ["logo.bin", "src/shell/App.tsx"]


def previous_branch(shots=False):
    """切回最近分支，并从成功反馈定位记录。远程链接只读本地配置。"""
    with Fixture() as f:
        f.git("add", ".")
        f.git("commit", "-qm", "Local snapshot")
        f.git("branch", "topic")
        f.git("remote", "add", "origin", "git@github.com:example/project.git")
        sha = f.git_strip("rev-parse", "HEAD")
        run_steps("""
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Local snapshot")
await app.press("Switch branch")
await app.waitFor("Switch to topic")
await app.press("Switch to topic")
await app.waitFor("Switch succeeded")
await app.press("Operation details")
await app.waitFor("Show all operations")
await app.press("Hide Git Console")
await app.waitUntil(()=>app.texts().filter(t=>t==="topic").length===2)
await app.keyboard.press("mod+shift+b")
await app.waitUntil(()=>app.texts().filter(t=>t==="main").length===2 && app.texts().includes("Switch succeeded"))
await app.keyboard.press("mod+o")
await app.waitFor("Find file by name")
await app.type("Find file by name","App.tsx:2")
await app.waitFor("Open src/shell/App.tsx")
await app.keyboard.press("Enter")
await app.waitFor("Ln 2, Col 1")
await app.rightClick("Tab src/shell/App.tsx")
await app.chooseMenuItem("Copy > Remote Link")
await app.waitUntil(()=>app.clipboard()==="https://github.com/example/project/blob/OBJECT/src/shell/App.tsx#L2")
""".replace("ROOT",str(f.repo)).replace("OBJECT",sha), env=f.env)
        assert f.git_strip("branch", "--show-current") == "main"


def warnings(shots=False):
    """只检查已选文件，取消提醒不创建提交，明确继续后才写入。"""
    with Fixture() as f:
        (f.repo / "private.key").write_text("example only")
        before = f.git_strip("rev-parse", "HEAD")
        drive(f, """
await app.press("Include untracked:private.key")
await app.type("Draft","Review file")
await app.press("Commit changes")
await app.waitFor("Commit warnings")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("Commit warnings"))
""")
        assert f.git_strip("rev-parse", "HEAD") == before
        drive(f, """
await app.press("Include untracked:private.key")
await app.type("Draft","Checked")
await app.press("Commit changes")
await app.waitFor("Commit Anyway")
await app.press("Commit Anyway")
await app.waitFor("Commit succeeded")
""")
        assert f.git_strip("show","--pretty=","--name-only","HEAD") == "private.key"


def hooks(shots=False):
    """拒绝提交的错误弹窗、修订提交与跳过钩子。"""
    with Fixture() as f:
        f.git("add", "new-file.txt")
        f.git("commit", "-qm", "Only new file", "--", "new-file.txt")
        hook = f.repo / ".git/hooks/pre-commit"
        hook.write_text("#!/bin/sh\necho rejected >&2\nexit 1\n")
        hook.chmod(0o755)
        f.git("config", "core.hooksPath", str(hook.parent))
        parent = f.git_strip("rev-parse", "HEAD^")
        drive(
            f,
            """
await app.press("Include untracked:src/shell/Panel.tsx")
await app.type("Draft","Blocked new file")
await app.press("Commit changes")
await app.waitUntil(() => app.count("View errors") === 1)
await app.press("View errors")
await app.waitUntil(() => app.texts().includes("Commit failed") && app.texts().some(t => t.includes("rejected")))
const errorBox = app.layout("View errors"), fetchBox = app.layout("Fetch actions")
if (!errorBox || !fetchBox || errorBox.x >= fetchBox.x) throw Error("Error button must precede Fetch")
await app.press("Copy error")
await app.waitUntil(() => app.clipboard()?.includes("rejected"))
await app.press("OK")
await app.waitUntil(() => !app.count("View errors") && app.count("Git Console") === 1)
await app.waitUntil(() => app.value("Draft") === "Blocked new file")
await app.waitUntil(() => app.texts().some(t => t.includes("1 included")))
""",
        )
        assert "?? src/shell/Panel.tsx" in f.git("status", "--porcelain")
        drive(
            f,
            """
await app.press("Amend")
await app.waitUntil(() => app.value("Draft") === "Only new file")
await app.type("Draft"," (edited)")
await app.press("Amend commit")
await app.waitUntil(() => app.count("View errors") === 1)
await app.press("Skip hooks")
await app.press("Amend commit")
await app.waitUntil(() => app.texts().includes("Amend succeeded"))
""",
        )
        assert f.git_strip("rev-parse", "HEAD^") == parent
        assert "edited" in f.git_strip("log", "-1", "--format=%s")
        assert f.git("show", ":src/shell/App.tsx") == "const value = 2;\n"
        assert f.git("show", "HEAD:src/shell/App.tsx") == "const value = 1;\n"


def sync(shots=False):
    """提交并推送已暂存内容。"""
    with Fixture() as f:
        remote = make_remote(f)
        drive(
            f,
            """
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.waitUntil(()=>app.texts().some(t=>t.includes("1 staged")))
await app.press("src/shell/App.tsx")
await app.waitUntil(()=>app.texts().includes("const value = 2;"))
if(app.texts().includes("const extra = true;")) throw Error("Unstaged content leaked")

await app.type("Draft","Push staged only")
await app.press("Commit options")
await app.chooseMenuItem("Commit and Push")
await app.waitUntil(() => app.texts().includes("Commit & Push succeeded"))
""",
        )
        assert f.git_strip("--git-dir=" + str(remote), "rev-parse", "main") == f.git_strip(
            "rev-parse", "HEAD"
        )
        assert f.git("show", "HEAD:src/shell/App.tsx") == "const value = 2;\n"
        assert "extra" in f.file.read_text()


    # 强推需要确认，取消后可从主按钮直接推送到临时远端。
    with Fixture() as f:
        f.git("add", ".")
        f.git("commit", "-qm", "Baseline")
        remote = make_remote(f)
        before = f.git_strip("rev-parse", "HEAD")
        f.git("commit", "--allow-empty", "-qm", "Already ahead")
        f.file.write_text("const value = 4;\n")
        drive(f, """
await app.press("Toggle active changelist")
await app.type("Draft","Local only")
await app.press("Commit options")
await app.chooseMenuItem("Commit and Force Push")
await app.waitFor("Local only · 2")
await app.press("Cancel")
await app.waitFor("Push 2↑")
await app.waitFor("Push commits")
await app.press("Commit options")
await app.chooseMenuItem("Force push with lease…")
await app.waitFor("Force push")
await app.waitFor("Local only · 2")
await app.press("Cancel")
await app.press("Push commits")
await app.waitFor("Push succeeded")
await app.waitFor("Commit changes")
""")
        assert not f.git_strip("status", "--porcelain")
        assert f.git_strip("rev-parse", "HEAD") != before
        assert f.git_strip("--git-dir=" + str(remote), "rev-parse", "main") == f.git_strip("rev-parse", "HEAD")


def actions(shots=False):
    """暂存、取消暂存、回滚与忽略文件。"""
    with Fixture() as f:
        # 先提交基础仓库里已暂存的 App.tsx，使后续暂存区断言只针对 logo.bin。
        f.git("commit", "-qm", "Staged edit")
        drive(
            f,
            """
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.rightClick("logo.bin")
await app.chooseMenuItem("Stage · 1")
await app.waitFor("Stage succeeded")
""",
        )
        assert f.git_strip("diff", "--cached", "--name-only") == "logo.bin"
        drive(
            f,
            """
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.rightClick("logo.bin")
await app.chooseMenuItem("Unstage · 1")
await app.waitFor("Unstage succeeded")
""",
        )
        assert not f.git_strip("diff", "--cached", "--name-only")
        drive(
            f,
            """
await app.rightClick("logo.bin")
await app.chooseMenuItem("Discard Changes…")
await app.waitUntil(()=>app.count("Discard Changes") > 0 && app.enabled("Discard Changes"))
await app.press("Discard Changes")
await app.waitFor("Discard Changes succeeded")
""",
        )
        assert (f.repo / "logo.bin").read_bytes() == bytes(range(256))
        for name in ["scratch.txt", "temp[1].txt"]:
            (f.repo / name).write_text("local")
            drive(
                f,
                f"""
await app.rightClick("{name}")
await app.chooseMenuItem("Add to .gitignore…")
await app.waitFor("Ignore")
await app.press("Ignore")
await app.waitUntil(() => app.texts().includes("Ignore succeeded"))
""",
            )
            f.git("check-ignore", name)


def missing_tool(shots=False):
    with Fixture() as f:
        f.git("commit","-qm","Staged edit")
        hook=f.folder/"pre-commit"
        hook.write_text("#!/bin/sh\necho 'node: not found' >&2\nexit 1\n")
        hook.chmod(0o755)
        f.git("config","core.hooksPath",str(f.folder))
        drive(f,"""
await app.press("Toggle active changelist")
await app.waitUntil(()=>app.texts().some(t=>t.includes("2 included")))
await app.type("Draft","Keep this draft")
await app.press("Commit changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.press("Open Tools settings")
await app.waitFor("node path")
await app.press("Close")
await app.waitUntil(()=>app.value("Draft")==="Keep this draft")
""")
        assert f.git_strip("log","-1","--format=%s")=="Staged edit"


def push_failure(shots=False):
    """远端拒绝推送时保留本地提交并显示错误详情。"""
    with Fixture() as f:
        # 先提交基础仓库里已暂存的 App.tsx，避免选中工作区修改时与暂存内容重叠。
        f.git("commit", "-qm", "Staged edit")
        remote = make_remote(f)
        previous = f.git_strip("rev-parse", "HEAD")
        reject = remote / "hooks/pre-receive"
        reject.write_text("#!/bin/sh\nexit 1\n")
        reject.chmod(0o755)
        f.git("--git-dir=" + str(remote), "config", "core.hooksPath", str(reject.parent))
        drive(
            f,
            """
await app.press("Include work:src/shell/App.tsx")
await app.type("Draft","Local only")

await app.press("Commit options")
await app.chooseMenuItem("Commit and Push")
await app.waitUntil(() => app.count("View errors") === 1)
await app.press("View errors")
await app.waitUntil(() => app.texts().some(t => t.includes("Committed locally") && t.includes("Push failed")) && app.texts().includes("Local only"))
await app.waitFor("The server rejected the update. Check the remote policy and the output in Git Console.")
await app.press("View Git Console")
await app.waitFor("Hide Git Console")
await app.waitFor("Show all operations")
if(app.count("Clear"))throw Error("Filtered console must not clear hidden operations")
await app.press("Show all operations")
await app.waitFor("Clear")
await app.press("View errors")
await app.press("OK")
""",
        )
        assert f.git_strip("rev-parse", "HEAD^") == previous
        assert f.git_strip("--git-dir=" + str(remote), "rev-parse", "main") == previous


def stale_selection(mode):
    """选好文件后，模拟另一客户端切换分支或暂存文件。"""
    from concurrent.futures import ThreadPoolExecutor
    from pathlib import Path
    import time

    with Fixture() as f, ThreadPoolExecutor(max_workers=1) as worker:
        head = f.git_strip("rev-parse", "HEAD")
        # 宿主截图完成即表示已选中文件，不需要在应用中增加测试入口。
        marker = Path("files.local/shots") / (f.folder.name + "-selected.png")
        marker.parent.mkdir(parents=True, exist_ok=True)

        def change():
            for _ in range(600):
                if marker.exists():
                    break
                time.sleep(.05)
            else:
                raise TimeoutError("Changes did not signal selection")
            if mode == "branch":
                f.git("switch", "-qc", "external")
            else:
                (f.repo / "external").write_text("staged externally\n")
                f.git("add", "external")
            return f.git("ls-files", "--stage")

        changed = worker.submit(change)
        try:
            drive(f, """
await app.press("Include untracked:new-file.txt")
await app.type("Draft","Keep this draft")
await app.screenshot("MARKER")
await app.wait(700)
await app.press("Commit changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitUntil(()=>app.texts().some(t=>t.includes("HEAD or index changed")))
await app.press("OK")
await app.waitUntil(()=>app.value("Draft")==="Keep this draft")
""".replace("MARKER", str(marker)))
            assert f.git("ls-files", "--stage") == changed.result()
            assert f.git_strip("rev-parse", "HEAD") == head
            assert f.git_strip("branch", "--show-current") == ("external" if mode == "branch" else "main")
        finally:
            marker.unlink(missing_ok=True)


def guarded(shots=False):
    """外部锁和切换冲突均不得改变分支、索引、草稿或工作区。"""
    for mode in ("branch", "index"):
        stale_selection(mode)
    with Fixture() as f:
        head = f.git_strip("rev-parse", "HEAD")
        index = f.git("ls-files", "--stage")
        content = f.file.read_bytes()
        lock = f.repo / ".git/index.lock"
        lock.write_text("owned by another process")
        drive(f, """
await app.press("Include untracked:new-file.txt")
await app.type("Draft","Keep this draft")
await app.press("Commit changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("Check for another Git process and verify write access to the index.")
await app.press("OK")
await app.waitUntil(() => app.value("Draft") === "Keep this draft" && app.texts().some(t => t.includes("1 included")))
""")
        assert lock.read_text() == "owned by another process"
        assert f.git_strip("rev-parse", "HEAD") == head
        assert f.git("ls-files", "--stage") == index
        lock.unlink()
        # 目标分支跟踪 old.txt，自动储藏不会移走这个同名未跟踪文件。
        obstacle = f.repo / "old.txt"
        obstacle.write_text("local only")
        drive(f, """
await app.press("Switch branch")
await app.type("Find branch","feature/test")
await app.keyboard.press("Enter")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("Review local files and commit, stash or back them up first.")
await app.press("OK")
await app.waitFor("main")
""")
        assert f.git_strip("branch", "--show-current") == "main"
        assert f.git_strip("rev-parse", "HEAD") == head
        assert f.git("ls-files", "--stage") == index
        assert f.file.read_bytes() == content
        assert obstacle.read_text() == "local only"
        assert not f.git_strip("stash", "list")

        # 移走阻挡切换的测试文件后，目标分支与已暂存改动冲突，必须保留储藏。
        obstacle.unlink()
        drive(f, """
await app.press("Switch branch")
await app.type("Find branch","feature/test")
await app.keyboard.press("Enter")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("Restore saved edits failed")
await app.waitFor("Check the current branch, Changes and the saved stash before retrying.")
await app.press("OK")
await app.waitFor("Review stash")
""")
        assert f.git_strip("branch", "--show-current") == "feature/test"
        assert f.git("show", "stash@{0}:src/shell/App.tsx", text=False) == content
        assert f.git("show", "stash@{0}^2:src/shell/App.tsx") == "const value = 2;\n"


def permission(shots=False):
    """拒绝更新分支引用时不推进 HEAD，不丢失索引、草稿或选择。"""
    with Fixture() as f:
        head = f.git_strip("rev-parse", "HEAD")
        index = f.git("ls-files", "--stage")
        refs = f.repo / ".git/refs/heads"
        mode = refs.stat().st_mode & 0o777
        try:
            refs.chmod(0o555)
            drive(f, """
await app.press("Include untracked:new-file.txt")
await app.type("Draft","Keep on permission failure")
await app.press("Commit changes")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("Check access permissions for the file or remote repository.")
await app.press("OK")
await app.waitUntil(() => app.value("Draft") === "Keep on permission failure" && app.texts().some(t => t.includes("1 included")))
""")
        finally:
            refs.chmod(mode)
        assert f.git_strip("rev-parse", "HEAD") == head
        assert f.git("ls-files", "--stage") == index
        assert (f.repo / "new-file.txt").read_text() == "untracked\n"
        assert not list((f.repo / ".git").glob("gitui-partial-*"))


def cancel_transfer(shots=False):
    """临时远端延迟传输，验证取消后进程退出且写入锁释放。"""
    import os
    import time

    for action in ("Fetch", "Push"):
        with Fixture() as f:
            remote = make_remote(f)
            previous = f.git_strip("rev-parse", "HEAD")
            f.git("commit", "-qm", "Local commit")
            head = f.git_strip("rev-parse", "HEAD")
            f.git("remote", "add", "backup", str(remote))
            marker = f.folder / "transfer.pid"
            helper = f.folder / "pre-push"
            # 用 exec 保留 PID，取消后检查实际传输子进程，不依赖界面上的进度消失。
            helper.write_text(f'#!/bin/sh\necho $$ > "{marker}"\nexec /bin/sleep 15\n')
            helper.chmod(0o755)
            if action == "Fetch":
                f.git("config", "remote.origin.uploadpack", str(helper))
            else:
                f.git("config", "core.hooksPath", str(f.folder))
            drive(f, """
await app.rightClick("Pull actions")
await app.chooseMenuItem("Pull…")
await app.waitFor("Pull · origin")
await app.press("Cancel")
await app.waitUntil(()=>!app.count("Pull · origin"))
await app.press("ACTION actions")
await app.waitFor("Cancel LOWER")
await app.waitUntil(()=>app.texts().includes("3s"))
await app.press("Cancel LOWER")
await app.waitFor("View errors")
await app.press("View errors")
await app.waitFor("Check local and remote references before retrying. Some updates may already have completed.")
await app.press("OK")
await app.waitUntil(()=>!app.count("Cancel LOWER"))
await app.rightClick("Fetch actions")
await app.chooseMenuItem("Fetch backup")
await app.waitUntil(()=>app.texts().includes("Fetch succeeded"))
""".replace("ACTION", action).replace("LOWER", action.lower()))
            pid = int(marker.read_text())
            for _ in range(20):
                try:
                    os.kill(pid, 0)
                except ProcessLookupError:
                    break
                time.sleep(0.05)
            else:
                raise AssertionError(f"{action} child still running")
            assert f.git_strip("rev-parse", "HEAD") == head
            assert f.git_strip("--git-dir=" + str(remote), "rev-parse", "main") == previous
            assert f.git_strip("rev-parse", "refs/remotes/backup/main") == previous
            assert not (f.repo / ".git/index.lock").exists()


CASES = {
    "write-previous": ("快速切回分支与复制代码链接", previous_branch),
    "write-warnings": ("提交风险提醒与取消", warnings),
    "write-permission": ("分支引用无写入权限时保留提交现场", permission),
    "write-cancel": ("取消传输并验证子进程退出", cancel_transfer),
    "write-guarded": ("外部索引锁与切换分支失败保护", guarded),
    "write-commit": ("输入快捷键、暂存切换与变更列表提交", commit),
    "write-hooks": ("拒绝提交的错误弹窗、修订提交与跳过钩子", hooks),
    "write-sync": ("提交并推送已暂存内容", sync),
    "write-actions": ("暂存、取消暂存、回滚与忽略文件", actions),
    "write-missing-tool": ("钩子工具缺失定位",missing_tool),
    "write-push-failure": ("远端拒绝推送时保留本地提交并显示错误详情", push_failure),
}


def undo_commit(shots=False):
    """撤销只移动当前分支，暂存树和已有工作区内容保持不变。"""
    with Fixture() as f:
        f.git("commit", "-qm", "Local tip")
        parent = f.git_strip("rev-parse", "HEAD^")
        tree = f.git_strip("write-tree")
        content = f.file.read_bytes()
        drive(f, """
await app.waitFor("id:history-list >> Local tip")
await app.rightClick("id:history-list >> Local tip")
await app.chooseMenuItem("Undo Last Commit…")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Only local tracking")))
await app.press("Undo Commit")
await app.waitUntil(()=>app.value("Draft")==="Local tip")
""")
        assert f.git_strip("rev-parse", "HEAD") == parent
        assert f.git_strip("write-tree") == tree
        assert f.file.read_bytes() == content
    for published in (False, True):
        with Fixture() as f:
            if published:
                f.git("commit", "-qm", "Published tip")
                f.git("update-ref", "refs/remotes/origin/main", "HEAD")
            head = f.git_strip("rev-parse", "HEAD")
            tree = f.git_strip("write-tree")
            title = "Published tip" if published else "Update workspace"
            reason = "remote branch or tag" if published else "index changed"
            drive(f, """
await app.waitFor("id:history-list >> TITLE")
await app.rightClick("id:history-list >> TITLE")
await app.chooseMenuItem("Undo Last Commit…")
await app.waitUntil(()=>app.texts().some(t=>t.includes("REASON")))
await app.keyboard.press("Enter")
await app.waitFor("Undo Commit")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Undo Commit"))
""".replace("TITLE", title).replace("REASON", reason))
            assert f.git_strip("rev-parse", "HEAD") == head
            assert f.git_strip("write-tree") == tree
