"""独立 NSH List 挂载对照。每种行结构使用新进程，宿主仅采样自己的子进程。"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import ROOT, NSH, TEMP

source=ROOT
samples=[1,30,60]
def probe(mode,root):
    shutil.copytree(source/"src",root/"src")
    shutil.copytree(source/"ext", root/"ext", ignore=shutil.ignore_patterns("target"))
    for name in ["icon.png","theme.json", "nsh.lock","tsconfig.json"]:
        shutil.copy(source/name,root/name)
    shutil.copy(Path(__file__).with_name("ListProbe.tsx.in"),root/"App.tsx")
    config=json.loads((source/"nsh.json").read_text())
    config.pop("updater",None)
    config.update(name="ListProbe",id="dev.gitui.listprobe."+mode,
                  capabilities={"windows":True,"fs":{"read":[str(root)],"write":[str(root)]}})
    (root/"nsh.json").write_text(json.dumps(config))
    (root/"probe.ts").write_text(f'export const directory={json.dumps(str(root))},mode:string="{mode}",samples={samples};')
    subprocess.run([NSH,"package","--target","macos","--sign","-","-o","dist"],cwd=root,check=True,timeout=900)
    child=subprocess.Popen([str(root/"dist/ListProbe.app/Contents/MacOS/ListProbe")],cwd=root)
    try:
        for i in samples+[0]+([-1] if mode in ("commit","switch","remount") else []):
            marker=root/f"sample{i}"
            for _ in range(400):
                if marker.exists() and marker.stat().st_size: break
                if child.poll() is not None: raise RuntimeError("Probe exited")
                time.sleep(.05)
            else: raise TimeoutError((mode,i))
            state=json.loads(marker.read_text())
            assert bool(state["live"])==bool(i>0 and mode!="empty"),state
            report=subprocess.check_output(["vmmap","-summary",str(child.pid)],text=True,timeout=15)
            footprint=next(line for line in report.splitlines() if line.startswith("Physical footprint:"))
            print(mode,i,state,footprint,flush=True)
            (root/f"resume{i}").touch()
    finally:
        if child.poll() is None: child.terminate()
        child.wait(timeout=5)

if __name__=="__main__":
    modes=["remount","verify","switch","commit","same","clear","view","fixed","dynamic","reuse","empty","text","icons"]
    parser=argparse.ArgumentParser()
    parser.add_argument("--mode",choices=modes,action="append")
    selected=parser.parse_args().mode
    for mode in (selected or modes):
        with tempfile.TemporaryDirectory(dir=TEMP,prefix="gitui-list-") as folder:
            probe(mode,Path(folder))
