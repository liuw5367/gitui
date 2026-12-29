import { windowsAction } from "../windows";
import { windows, absoluteFolder, hostPath } from "../platform";
import { run } from "process";

// 只遍历普通目录，不跟随符号链接。遇到仓库即停止深入，同时识别 worktree 的 .git 文件。
const scanner = `
ObjC.import("Foundation");
function run(args) {
  const fm=$.NSFileManager.defaultManager;
  const found=[],queue=[args[0]];
  let skipped=0,seen=0;
  while(queue.length && seen++<30000 && found.length<1000) {
    const dir=queue.pop();
    if(fm.fileExistsAtPath(dir+"/.git")) { found.push(dir); continue; }
    const names=ObjC.deepUnwrap(fm.contentsOfDirectoryAtPathError(dir,null));
    if(!names) { skipped++; continue; }
    for(const name of names) {
      if(name.startsWith(".") || ["node_modules","target","DerivedData","Pods"].includes(name)) continue;
      const path=dir+"/"+name;
      const attr=fm.attributesOfItemAtPathError(path,null);
      if(attr && ObjC.unwrap(attr.objectForKey("NSFileType"))==="NSFileTypeDirectory") queue.push(path);
    }
  }
  return JSON.stringify({found,skipped,limited:queue.length>0});
}`;
export async function scan(
  root: string,
): Promise<{ found: string[]; skipped: number; limited: boolean }> {
  if (!absoluteFolder(root)) throw Error("Enter an absolute folder path");
  if (windows) {
    const reply = JSON.parse(await windowsAction("scan", root));
    return { ...reply, found: reply.found.map((path: string) => hostPath(path)) };
  }
  const out = await run("osascript", ["-l", "JavaScript", "-e", scanner, root], {
    timeoutMs: 60000,
  });
  if (out.code !== 0) throw Error(out.stderr || "Scan failed");
  return JSON.parse(out.stdout);
}
