"""独立签名测试包反复启动，验证保存、关窗保护与最后窗口退出。"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, SYSTEM_PATH, TEMP

parser = argparse.ArgumentParser()
parser.add_argument("--cycles", type=int, default=2)
parser.add_argument("--change-id", action="store_true", help="首次退出后更换临时应用 ID，验证磁盘配置保留")
args = parser.parse_args()
if args.cycles < 2:
    parser.error("至少两次启动才能检查恢复")

with tempfile.TemporaryDirectory(prefix="zars-exit-", dir=TEMP) as temp:
    root = Path(temp)
    app, repo = root / "probe", root / "sample repo"
    repo.mkdir()
    env = dict(os.environ, PATH=SYSTEM_PATH, GIT_CONFIG_GLOBAL="/dev/null",
               GIT_CONFIG_NOSYSTEM="1", GIT_ALLOW_PROTOCOL="file")
    subprocess.run([GIT, "init", "-qb", "main", str(repo)], env=env, check=True)
    for name in ["src", "licenses"]:
        shutil.copytree(ROOT / name, app / name)
    shutil.copytree(ROOT/"ext", app/"ext", ignore=shutil.ignore_patterns("target"))
    for name in ["App.tsx", "icon.png", "theme.json", "nsh.lock", "tsconfig.json", "LICENSE", "THIRD_PARTY_NOTICES.md"]:
        shutil.copy(ROOT / name, app / name)
    config = json.loads((ROOT / "nsh.json").read_text())
    config.update(name="ZarsExit", id="dev.gitui.exitprobe." + str(os.getpid()))
    config["capabilities"]["fs"] = {"read": [temp], "write": [temp]}
    (app / "nsh.json").write_text(json.dumps(config))
    storage = root / "storage.json"
    draft = "draft.v1:" + json.dumps([str(repo), "default"], separators=(",", ":"))
    storage.write_text(json.dumps({draft: "fix: keep my draft", "recent.v1": json.dumps([str(repo)]),
                                   "gitui.settings.1": json.dumps({"startupPage": "Repository"})}))

    def patch(name, old, new):
        file = app / name
        source = file.read_text()
        assert source.count(old) == 1, (name, old)
        file.write_text(source.replace(old, new))

    patch("src/settings/storage.ts", 'homedir() + "/.config/gitui"', json.dumps(temp))
    patch("src/repository/Browser.tsx", "if (alive) void checkOnLaunch", "if (false) void checkOnLaunch")
    # 只在临时副本接入真实窗口回调，保留原始退出模式和配置队列。
    patch("App.tsx", "  installMenu(", """  probe.close = closeFocusedWindow;
  probe.main = requestClose;
  probe.gallery = openGallery;
  installMenu(""")
    patch("App.tsx", "import { startDiagnostics", 'import { probe } from "./probe";\nimport { startDiagnostics')
    (app / "probe.ts").write_text('export const probe = {main:()=>{},close:()=>{},gallery:()=>{}};')
    patch("src/repository/Workspace.tsx", "import { Recovery }", """import { probe } from "../../probe";
import { Window, Menu } from "nsh/desktop";
import * as storage from "../settings/storage";
import { Recovery }""")
    patch("src/repository/Workspace.tsx", "  w.refresh();", """  w.refresh();
  const wait = (ms:number) => new Promise<void>(resolve=>setTimeout(resolve,ms));
  void (async () => {
    for (let i=0;i<200 && w.busy().length;i++) await wait(25);
    const round=Number(await storage.getItem("round") ?? "0");
    if (!round) {
      await w.write("Probe",async git=>{
        probe.close();
        await wait(150);
        if (!Window.get("main")) throw Error("Closed during write");
        await git.run(["status","--short"]);
      });
      if (w.failure()) throw Error("Probe write failed");
      probe.gallery();
      await wait(250);
    }
    if (round && (w.tab() !== "Branches" || !w.closedGroups().has("Tags")))
      throw Error("Workspace state lost on restart");
    w.showTab("Branches");
    w.closedGroups.set(new Set(["Tags"]));
    // 故意不等待写入，让退出逻辑负责排空队列。
    void storage.setItem("round",String(round+1));
    // 脱离测试宿主，交替走原生菜单 ⌘W 和 ⌘Q 对应的角色。
    if (!round) probe.main();
    else {
      Window.get("main")?.focus();
      await wait(300);
      if (round%2) Menu.perform("quit");
      else probe.close();
    }
    if (!round) {
      await wait(400);
      if (Window.get("main") || !Window.get("gallery")) throw Error("Incorrect window lifetime");
      await storage.setItem("gallery","ok");
      Window.get("gallery")!.close();
    }
  })();""")
    for i in range(args.cycles):
        if not i or (i == 1 and args.change_id):
            if i:
                config["id"] += ".upgraded"
                (app / "nsh.json").write_text(json.dumps(config))
            out = f"dist-{i}"
            subprocess.run([NSH, "package", "--target", "macos", "--sign", "-", "-o", out],
                           cwd=app, env=dict(env, PATH=os.environ["PATH"]), check=True, timeout=900)
            runner = app / out / "ZarsExit.app/Contents/MacOS/ZarsExit"
        try:
            subprocess.run([runner], cwd=app, env=env, check=True, timeout=12)
        except subprocess.TimeoutExpired:
            print((root / "application.log").read_text())
            raise
        data = json.loads(storage.read_text())
        assert data.get("round") == str(i + 1) and data.get("gallery") == "ok", data.keys()
        assert data.get(draft) == "fix: keep my draft"
        assert json.loads(data["recent.v1"])[0] == str(repo)
        assert json.loads(data["gitui.settings.1"])["startupPage"] == "Repository"
        log = (root / "application.log").read_text()
        events = [json.loads(line)["event"] for line in log.splitlines()]
        assert "repository.ready" in events and "window.closing" in events and temp not in log, events
        if i:
            assert (root / "application.previous.log").read_text() == previous
        else:
            assert events.index("write.done") < events.index("window.closing")
        previous = log
        print("verified exit", i + 1, flush=True)
