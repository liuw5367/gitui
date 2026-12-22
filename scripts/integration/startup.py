"""在临时仓库和独立 NSH 存储中检查启动页面。"""
import json
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory(prefix="gitui-startup-", dir="/private/tmp") as folder:
    repo = Path(folder) / "Startup repo"
    repo.mkdir()
    subprocess.run(["/usr/bin/git", "-C", str(repo), "init", "-qb", "main"], check=True)
    source = []
    for mode, paths, repository in [("Welcome", [str(repo)], False), ("Repository", [str(repo)], True), ("Repository", [], False), ("Repository", [str(repo / "missing")], False)]:
        data = {"gitui.settings.1": json.dumps({"startupPage": mode}), "recent.v1": json.dumps(paths)}
        source.append(f"""test({json.dumps(mode + str(paths))}, async () => {{
  const app = await open("./tests/DesktopPreview.tsx", {{platform: "macos", storage: {json.dumps(data)}}});
  if ({str(repository).lower()}) {{
    if (app.count("Repository path")) throw Error("Welcome flashed before repository discovery");
    await app.waitFor("Open repository path");
    if (app.count("Repository path")) throw Error("Welcome remained after repository discovery");
  }} else {{
    await app.waitFor("Repository path");
    if (app.count("Open repository path")) throw Error("Unexpected opened repository");
  }}
}});""")
    with tempfile.NamedTemporaryFile(mode="w", suffix=".test.tsx", dir=root) as script:
        script.write('import { open, test } from "nsh/test";\n' + "\n".join(source))
        script.flush()
        subprocess.run(["/opt/homebrew/bin/nsh", "test", "--target", "macos", Path(script.name).name], cwd=root, check=True)
