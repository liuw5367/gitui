import { absoluteFolder, hostPath, repositoryKey, windows } from "../platform";
import * as Storage from "../settings/storage";
import { FileDialog } from "nsh/desktop";
import { run } from "process";
import { Git } from "../git/executor";

export interface Repository {
  root: string;
  name: string;
  version: string;
}
export async function discover(path: string, git: Git) {
  if (!absoluteFolder(path)) throw Error("Enter an absolute folder path");
  const version = (await git.run(["--version"])).trim();
  const output = await git.run(["rev-parse", "--show-toplevel"]);
  const line = output.endsWith("\n") ? output.slice(0, -1) : output;
  const root = hostPath(windows && line.endsWith("\r") ? line.slice(0, -1) : line);
  if (!absoluteFolder(root) || root.includes("\uFFFD")) throw Error("Cannot resolve working tree");
  return { root, name: root.split("/").pop() || root, version };
}

export async function chooseFolder() {
  if (windows) return hostPath((await FileDialog.openFolder()) ?? "");
  const result = await run(
    "osascript",
    ["-e", 'POSIX path of (choose folder with prompt "Open Git repository")'],
    { timeoutMs: 300000 },
  );
  if (result.code !== 0 && !result.stderr.includes("-128"))
    throw Error(result.stderr || "Folder picker unavailable");
  return result.code === 0 ? result.stdout.slice(0, -1) : "";
}

const key = "recent.v1";
export async function recent(): Promise<string[]> {
  const data = await Storage.getItem(key);
  if (!data) return [];
  try {
    const paths = JSON.parse(data);
    if (!Array.isArray(paths)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const path of paths) {
      if (typeof path !== "string" || !absoluteFolder(path)) continue;
      const key = repositoryKey(path);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(hostPath(path));
      if (result.length === 20) break;
    }
    return result;
  } catch {
    return [];
  }
}
export function remember(paths: string[]) {
  return Storage.setItem(key, JSON.stringify(paths));
}

// 批量解析目录别名，无需为每条仓库路径启动 Git，也不改变保存的显示路径。
const resolvePaths = [
  'ObjC.import("Foundation");',
  "function run(paths) {",
  "  return JSON.stringify(paths.map(path => {",
  "    const url = $.NSURL.fileURLWithPathIsDirectory(path, true);",
  "    return ObjC.unwrap(url.URLByResolvingSymlinksInPath.path) || path;",
  "  }));",
  "}",
].join("\n");

export async function repositoryPathKeys(paths: string[]) {
  const keys = new Map<string, string>();
  if (windows) return new Map(paths.map((path) => [path, repositoryKey(path)]));
  for (let i = 0; i < paths.length; i += 64) {
    const batch = paths.slice(i, i + 64);
    const result = await run("osascript", ["-l", "JavaScript", "-e", resolvePaths, ...batch], {
      timeoutMs: 6000,
    });
    if (result.code !== 0) throw Error("Could not resolve repository paths");
    const resolved: string[] = JSON.parse(result.stdout);
    batch.forEach((path, j) => keys.set(path, resolved[j] ?? path));
  }
  return keys;
}
