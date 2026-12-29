"""在临时仓库和独立 NSH 存储中检查启动页面。"""
import json
import subprocess
import tempfile
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import ROOT, GIT, NSH, TEMP

root = ROOT
with tempfile.TemporaryDirectory(prefix="gitui-startup-", dir=TEMP) as folder:
    repo = Path(folder) / "Startup repo"
    repo.mkdir()
    subprocess.run([GIT, "-C", str(repo), "init", "-qb", "main"], check=True)
    source = []
    for mode, paths, repository in [("Welcome", [str(repo)], False), ("Repository", [str(repo)], True), ("Repository", [], False), ("Repository", [str(repo / "missing")], False)]:
        data = {"gitui.settings.1": json.dumps({"startupPage": mode}), "recent.v1": json.dumps(paths)}
        source.append(f"""test({json.dumps(mode + str(paths))}, async () => {{
  const app = await open("./tests/DesktopPreview.tsx", {{platform: "macos", storage: {json.dumps(data)}}});
  if ({str(repository).lower()}) {{
    if (app.count("Repository path")) throw Error("Welcome flashed before repository discovery");
    await app.waitFor("Repository title bar");
    if (app.count("Repository path")) throw Error("Welcome remained after repository discovery");
  }} else {{
    await app.waitFor("Repository path");
    if (app.count("Repository title bar")) throw Error("Unexpected opened repository");
  }}
}});""")
    other = Path(folder) / "Next repo"
    subprocess.run([GIT, "init", "-qb", "next", str(other)], check=True)
    slow = Path(folder) / "git"
    slow.write_text(f'#!/bin/sh\ncase "$*" in *"Startup repo"*) sleep 2;; esac\nexec "{GIT}" "$@"\n')
    slow.chmod(0o755)
    data = {"gitui.settings.1": json.dumps({"tools":{"git":str(slow)}}), "recent.v1": json.dumps([str(repo)])}
    source.append(f"""test("slow discovery stays read-only and can be cancelled", async () => {{
      const app = await open("./tests/DesktopPreview.tsx", {{platform:"macos", storage:{json.dumps(data)}}});
      await app.waitFor("Opening repository…");
      if (!app.count("Workspace") || app.count("Repository title bar") || app.texts().includes("Loading…"))
        throw Error("Expected only a pending workspace");
      await app.press("Cancel");
      await app.waitFor("Repository path");
      await app.type("Repository path",{json.dumps(str(other))});
      await app.press("Open");
      await app.waitFor("Repository title bar");
      await app.waitFor("next · no commits");
      await app.waitFor("No commits yet");
      await app.wait(2000);
      if (!app.texts().includes("Next repo") || app.texts().includes("Startup repo"))
        throw Error("Late discovery replaced the new repository");
    }});""")
    source.append(f"""test("close during discovery leaves only Gallery", async () => {{
      const app = await open("./tests/DesktopPreview.tsx", {{platform:"macos", storage:{json.dumps(data)}}});
      await app.waitFor("Opening repository…");
      await app.keyboard.press("mod+shift+d");
      await app.waitUntil(()=>app.windowIds().includes("gallery"));
      await app.window("main").pressClose();
      await app.waitUntil(()=>!app.windowIds().includes("main"));
      await app.wait(2000);
      if (app.windowIds().includes("main")) throw Error("Late discovery reopened a closed window");
    }});""")
    with tempfile.NamedTemporaryFile(mode="w", suffix=".test.tsx", dir=root) as script:
        script.write('import { open, test } from "nsh/test";\n' + "\n".join(source))
        script.flush()
        subprocess.run([NSH, "test", "--target", "macos", Path(script.name).name], cwd=root, check=True)
