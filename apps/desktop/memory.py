"""独立打包探针。只在临时副本插入计数器与关窗计时器，正式包不包含测试代码或文件权限。"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

os.chdir(Path(__file__).resolve().parent)
with tempfile.TemporaryDirectory(dir="/private/tmp", prefix="gitui-perf-") as directory:
    root=Path(directory)
    repo=root/"sample"
    repo.mkdir()
    env=dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1",
             PATH="/usr/bin:/bin:/usr/sbin:/sbin",GIT_ALLOW_PROTOCOL="file")
    def git(*args, data=None):
        subprocess.run(["git",*args],input=data,cwd=repo,env=env,text=True,check=True)
    git("init","-qb","main")
    def history():
        for i in range(3000):
            message=f"Revision {i}"
            yield f"commit refs/heads/main\ncommitter Test <probe@example.invalid> {1650000000+i} +0000\ndata {len(message)}\n{message}\n\n"
        yield "done\n"
    git("fast-import","--quiet",data="".join(history()))
    app=root/"probe"
    shutil.copytree("src",app/"src")
    for name in ["App.tsx","nsh.lock","icon.png","tsconfig.json"]:
        shutil.copy(name,app/name)
    config=json.loads(Path("nsh.json").read_text())
    config.update(name="GitUIMemory",id="dev.gitui.memoryprobe")
    config["capabilities"]["application"]=True
    config["capabilities"]["fs"]={"write":[directory]}
    (app/"nsh.json").write_text(json.dumps(config))
    def inject(name, old, new):
        file=app/name
        content=file.read_text()
        assert old in content
        file.write_text(content.replace(old,new,1))
    inject("src/repository/Browser.tsx","recent().then",f'Promise.resolve(["{repo}"]).then')
    inject("src/repository/Browser.tsx","save([repo.root, ...paths().filter(p => p !== repo.root)].slice(0, 20));","")
    inject("src/repository/Workspace.tsx","cleanup(() => w.dispose());","cleanup(() => { w.dispose(); live.commits=w.history().length; });")
    inject("src/repository/Workspace.tsx","  w.refresh();", """  w.refresh();
  live.sessions++;
  cleanup(()=>{live.sessions--;});
  effect(()=>{live.commits=w.history().length;});""")
    inject("src/repository/Workspace.tsx","import { Recovery }",'import { live } from "../../probe";\nimport { Recovery }')
    (app/"probe.ts").write_text("export const live={sessions:0,commits:0};")
    inject("App.tsx","import { Feedback }",'import { live } from "./probe";\nimport { writeFile } from "fs/promises";\nimport { Feedback }')
    inject("App.tsx",'  keymap.bind("mod+shift+d"', '''  let round=0;
  const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
  async function cycle() {
    await wait(1800);
    for (round=0;round<10;round++) {
      await writeFile("ROOT/open"+round,JSON.stringify(live));
      await wait(600);
      Window.get("main")?.close();
      await wait(1700);
      await writeFile("ROOT/closed"+round,JSON.stringify({...live,open:visible()}));
      if (round<9) {
        for (let i=0;i<100 && !visible();i++) await wait(100);
        await wait(1500);
      }
    }
    await wait(800);
    Application.quit();
  }
  void cycle();
  keymap.bind("mod+shift+d"'''.replace('ROOT',directory))
    subprocess.run(["/opt/homebrew/bin/nsh","package","--target","macos","--sign","-","-o","dist"],
                   cwd=app,env=env,check=True)
    bundle=app/"dist/GitUIMemory.app"
    child=subprocess.Popen([str(bundle/"Contents/MacOS/GitUIMemory")],env=env)
    try:
        for i in range(10):
            for phase in ["open","closed"]:
                marker=root/(phase+str(i))
                for tick in range(150):
                    if marker.exists() and marker.stat().st_size: break
                    if child.poll() is not None: raise RuntimeError("Probe exited early")
                    time.sleep(.1)
                state=json.loads(marker.read_text())
                rss=int(subprocess.check_output(["ps","-o","rss=","-p",str(child.pid)]))
                print(i,phase,rss,"KiB",state,flush=True)
                if phase=="open":
                    assert state["sessions"]==1 and state["commits"]==200
                else:
                    assert not state["open"] and not state["sessions"] and not state["commits"]
                    if i<9: subprocess.run(["open",str(bundle)],check=True)
        child.wait(timeout=5)
    finally:
        if child.poll() is None:
            child.terminate()
            child.wait(timeout=5)
