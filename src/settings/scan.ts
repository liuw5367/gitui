import { windowsAction } from "../windows";
import { windows, absoluteFolder, hostPath, repositoryKey } from "../platform";
import { run } from "process";

// 盘符根目录必须保留斜杠。仅统一宿主目录，不改写 Git 文件名。
export function scanPath(input: string, win = windows) {
  let path = hostPath(input, win);
  if (!absoluteFolder(path, win)) return path;
  const minimum = win && !path.startsWith("//") ? 3 : 1;
  while (path.length > minimum && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

export function uniqueFolders(paths: string[], win = windows) {
  const seen = new Map<string, string>();
  for (const value of paths) {
    const path = scanPath(value, win);
    const key = repositoryKey(path, win);
    if (!seen.has(key)) seen.set(key, path);
  }
  return [...seen.values()];
}

// 旧配置只有扁平列表时，结果归到最长匹配的扫描根目录，不能把项目同名前缀当成子目录。
export function restoreScans(
  initial: { roots: string[]; repositories: string[]; scanResults?: Record<string, string[]> },
  win = windows,
) {
  const key = (path: string) => repositoryKey(scanPath(path, win), win);
  const roots = uniqueFolders(initial.roots, win);
  const grouped = new Map<string, string[]>();
  for (const [root, rows] of Object.entries(initial.scanResults ?? {})) {
    const id = key(root);
    grouped.set(id, [...(grouped.get(id) ?? []), ...rows]);
  }
  const legacy = new Map<string, string[]>();
  const ordered = roots.map(key).sort((a, b) => b.length - a.length);
  for (const path of initial.repositories) {
    const id = key(path);
    const root =
      ordered.find((r) => id === r || id.startsWith(r.endsWith("/") ? r : r + "/")) ?? "";
    const rows = legacy.get(root) ?? [];
    rows.push(path);
    legacy.set(root, rows);
  }
  return {
    folders: roots.map((path) => ({
      path,
      found: uniqueFolders(grouped.get(key(path)) ?? legacy.get(key(path)) ?? [], win),
    })),
    unassigned: uniqueFolders(legacy.get("") ?? [], win),
  };
}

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
  root = scanPath(root);
  if (!absoluteFolder(root)) throw Error("Enter an absolute folder path");
  if (windows) {
    const reply = JSON.parse(await windowsAction("scan", root));
    return { ...reply, found: uniqueFolders(reply.found) };
  }
  const out = await run("osascript", ["-l", "JavaScript", "-e", scanner, root], {
    timeoutMs: 60000,
  });
  if (out.code !== 0) throw Error(out.stderr || "Scan failed");
  return JSON.parse(out.stdout);
}
