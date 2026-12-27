"""本机临时签名、下载及损坏补丁回退演练。仅下载，不安装。"""
import functools
import http.server
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import NSH, SYSTEM_PATH, TEMP


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        requests.append(self.path)
        del self.headers["If-Modified-Since"]
        super().do_GET()


with tempfile.TemporaryDirectory(dir=TEMP) as folder:
    root = Path(folder)
    public = root / "public"
    public.mkdir()
    env = dict(os.environ, PATH=SYSTEM_PATH)
    requests = []

    def run(*args):
        subprocess.run(args, cwd=root, env=env, timeout=90, check=True)

    run(NSH, "keygen", "trial")
    handler = functools.partial(Handler, directory=str(public))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}"
        config = dict(name="PatchProbe", id="com.example.probe" + uuid.uuid4().hex,
                      updater=dict(url=url + "/latest.json", publicKey=(root / "trial.pub").read_text().strip()),
                      capabilities=dict(application=True, windows=True, fs=dict(write=[folder])))
        (root / "App.tsx").write_text('''
import { mount, View } from "nsh";
import { Application, Window } from "nsh/desktop";
import { checkForUpdate, downloadUpdate } from "nsh/updater";
import { writeFile } from "fs/promises";
function App() {
  async function check() {
    let result = "none";
    try {
      if (await checkForUpdate()) {
        await downloadUpdate();
        result = "ok";
      }
    } catch(e) { result = String(e); }
    await writeFile("ROOT/result", result);
    Application.quit();
  }
  setTimeout(() => void check(), 400);
  return <Window id="probe" title="Patch probe"><View/></Window>;
}
mount(App);
'''.replace("ROOT", folder))
        for build in (1, 2):
            config.update(version=f"1.0.{build}", build=build)
            (root / "nsh.json").write_text(json.dumps(config))
            run(NSH, "package", "--target", "macos", "--sign", "-", "-o", f"v{build}")
        archive = public / "PatchProbe-1.0.2-macos-aarch64.tar.gz"
        (root / "v2" / archive.name).rename(archive)
        run(NSH, "update-manifest", "--key", "trial.secret", "--base-url", url,
            "--previous", "v1/PatchProbe-1.0.1-macos-aarch64.tar.gz", "-o", public, archive)
        patch, = public.glob("*.patch")
        for corrupt in (False, True):
            if corrupt:
                patch.write_bytes(b"broken")
            requests.clear()
            run("v1/PatchProbe.app/Contents/MacOS/PatchProbe")
            result = root / "result"
            assert result.read_text() == "ok", result.read_text()
            result.unlink()
            assert "/" + patch.name in requests, requests
            assert ("/" + archive.name in requests) == corrupt, requests
        print("Verified delta download and full archive fallback", archive.stat().st_size)
