"""用隔离的旧版本应用检查本地签名清单，不安装、不访问远端。"""
import functools
import http.server
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import NSH, ROOT, SYSTEM_PATH, TEMP

os.chdir(ROOT)
config=json.loads(Path("nsh.json").read_text())
version=config["version"]
output=Path(".nsh/package")/("v"+version)
with tempfile.TemporaryDirectory(dir=TEMP) as folder:
    root=Path(folder)
    public=root/"public"
    public.mkdir()
    for name in ("latest.json","latest.json.sig"):
        (public/name).write_bytes((output/name).read_bytes())
    class FreshHandler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            del self.headers["If-Modified-Since"]
            super().do_GET()
    handler=functools.partial(FreshHandler,directory=str(public))
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        url=f"http://127.0.0.1:{server.server_port}/latest.json"
        config["updater"].pop("github")
        config["updater"]["url"]=url
        config.update(name="GitUIProbe",version="0.0.1",build=0,capabilities={"windows":True,"application":True,"fs":{"write":[folder]}})
        for key in ("dependencies","icon"): config.pop(key)
        (root/"nsh.json").write_text(json.dumps(config))
        (root/"App.tsx").write_text('''
import { mount, View } from "nsh";
import { Application, Window } from "nsh/desktop";
import { checkForUpdate } from "nsh/updater";
import { writeFile } from "fs/promises";
function App() {
  async function check() {
    let result;
    try { result=(await checkForUpdate())?.version ?? "none"; }
    catch(e) { result=String(e); }
    await writeFile("ROOT/result",result);
    Application.quit();
  }
  setTimeout(()=>void check(),400);
  return <Window id="probe" title="Update probe"><View/></Window>;
}
mount(App);
'''.replace("ROOT",folder))
        env=dict(os.environ,PATH=SYSTEM_PATH)
        subprocess.run([NSH,"package","--target","macos","--sign","-","-o","dist"],cwd=root,env=env,check=True)
        def check():
            subprocess.run([str(root/"dist/GitUIProbe.app/Contents/MacOS/GitUIProbe")],cwd=root,env=env,timeout=20,check=True)
            result=(root/"result").read_text()
            (root/"result").unlink()
            return result
        result=check()
        assert result==version, result
        with (public/"latest.json").open("a") as file: file.write(" ")
        error=check()
        assert "sign" in error.lower(),error
        print("Verified signed release",version,"and rejected altered manifest")
