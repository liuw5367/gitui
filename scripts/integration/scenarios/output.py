"""Git 输出日志：只记录写入操作，展示完整命令与输出全文，新操作在上。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Changes"))
await app.keyboard.press("mod+r")
await app.wait(400)
await app.press("Git output")
await app.waitUntil(() => app.texts().includes("No Git operations yet"))
await app.press("Close Git output")
await app.press("Staging")
await app.rightClick("src/shell >> nth=0")
await app.chooseMenuItem("Stage · 1")
await app.waitUntil(()=>app.texts().includes("Stage succeeded"))
await app.rightClick("src/shell >> nth=0")
await app.chooseMenuItem("Unstage · 1")
await app.waitUntil(()=>app.texts().includes("Unstage succeeded"))
await app.press("Git output")
await app.waitUntil(()=>app.count("Close Git output")===1)
await app.waitUntil(()=>app.texts().some(t=>/^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}$/.test(t)))
const newest = app.layout("id:operation-2"), older = app.layout("id:operation-1")
if (!newest || !older || newest.y >= older.y) throw Error("newest operation must be on top: " + JSON.stringify({newest, older}))
if (!app.texts().some(t=>t.includes("git") && t.includes("reset"))) throw Error("full command missing")
if (app.texts().some(t=>t.includes("status --porcelain"))) throw Error("query command must not be logged")
await app.press("Copy operation >> nth=0")
await app.waitUntil(()=>(app.clipboard() ?? "").includes("git -C 'ROOT'") && (app.clipboard() ?? "").includes("reset") && (app.clipboard() ?? "").includes("succeeded") && /^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}/.test(app.clipboard() ?? ""))
await app.press("Close Git output")
await app.press("Changelists")
await app.press("Include untracked:new-file.txt")
await app.type("Draft","Blocked log commit")
await app.press("Commit changes")
await app.waitUntil(() => app.count("View errors") === 1)
await app.press("View errors")
await app.waitUntil(() => app.texts().some(t => t.includes("rejected full output")))
await app.press("OK")
await app.waitUntil(() => !app.count("View errors"))
await app.press("Git output")
await app.waitUntil(()=>app.count("Close Git output")===1)
const failed = app.layout("id:operation-3"), unstage = app.layout("id:operation-2"), stage = app.layout("id:operation-1")
if (!failed || !unstage || !stage || !(failed.y < unstage.y && unstage.y < stage.y)) throw Error("newest operation must be on top: " + JSON.stringify({failed, unstage, stage}))
await app.waitUntil(() => app.texts().some(t => t.includes("rejected full output")))
if (!app.texts().includes("Exit 1")) throw Error("failed command exit code missing")
if (app.texts().some(t => t.includes("rev-parse") || t.includes("write-tree") || t.includes("status --porcelain"))) throw Error("internal query must not be logged")
await app.press("Copy operation >> nth=0")
await app.waitUntil(()=>(app.clipboard() ?? "").includes("commit -F -") && (app.clipboard() ?? "").includes("rejected full output") && (app.clipboard() ?? "").includes("failed"))
SHOT output
"""

PULL_STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Changes"))
await app.press("Pull actions")
await app.waitUntil(()=>app.texts().includes("Pull succeeded"))
await app.press("Git output")
await app.waitUntil(()=>app.count("Close Git output")===1)
const commands = app.texts().filter(t=>t.includes("git -C 'ROOT'"))
if (commands.length !== 1 || !commands[0].includes("pull --no-rebase --no-edit") || !commands[0].includes("-- origin refs/heads/main")) throw Error("only pull command expected: " + JSON.stringify(commands))
if (!app.texts().some(t=>t.includes("Fast-forward") || t.includes("remote.txt"))) throw Error("pull output missing")
if (!app.texts().includes("output") || app.texts().includes("stderr")) throw Error("successful stderr must be shown as normal output")
await app.press("Close Git output")
"""


def run(shots=False):
    with Fixture() as f:
        hook = f.repo / ".git/hooks/pre-commit"
        hook.write_text("#!/bin/sh\necho 'rejected full output' >&2\nexit 1\n")
        hook.chmod(0o755)
        f.git("config", "core.hooksPath", str(hook.parent))
        run_steps(render(STEPS, {"ROOT": f.repo}, shots), env=f.env)
    with Fixture() as f:
        f.git("reset", "--hard", "-q")
        f.git("clean", "-fdq")
        remote = f.folder / "origin.git"
        f.git("init", "--bare", "-q", "-b", "main", str(remote))
        f.git("remote", "add", "origin", str(remote))
        f.git("push", "-q", "-u", "origin", "main")
        peer = f.folder / "peer"
        f.git("clone", "-q", str(remote), str(peer))
        (peer / "remote.txt").write_text("remote update\n")
        f.git("add", "remote.txt", cwd=peer)
        f.git("commit", "-qm", "Remote update", cwd=peer)
        f.git("push", "-q", cwd=peer)
        run_steps(render(PULL_STEPS, {"ROOT": f.repo}), env=f.env)
