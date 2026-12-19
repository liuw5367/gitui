import { Storage } from "nsh";
import { run } from "process";
import { Git } from "../git/executor";

export interface Repository { root: string; name: string; version: string }
export async function discover(path: string, git: Git) {
  if (!path.startsWith("/") || path.includes("\0")) throw Error("Enter an absolute folder path");
  const version = (await git.run(["--version"])).trim();
  const output = await git.run(["rev-parse", "--show-toplevel"]);
  const root = output.endsWith("\n") ? output.slice(0, -1) : output;
  if (!root.startsWith("/") || root.includes("\uFFFD")) throw Error("Cannot resolve working tree");
  return { root, name: root.split("/").pop() || root, version };
}

export async function chooseFolder() {
  // NSH 的 pickFolder 会枚举文件。固定系统脚本只请求目录路径，不拼接用户输入。
  const result = await run("osascript", ["-e", 'POSIX path of (choose folder with prompt "Open Git repository")'],
    { timeoutMs: 300000 });
  if (result.code !== 0 && !result.stderr.includes("-128")) throw Error(result.stderr || "Folder picker unavailable");
  return result.code === 0 ? result.stdout.slice(0, -1) : "";
}

const key = "recent.v1";
export async function recent(): Promise<string[]> {
  const data = await Storage.getItem(key);
  if (!data) return [];
  try {
    const paths = JSON.parse(data);
    return Array.isArray(paths) ? paths.filter(p => typeof p === "string" && p.startsWith("/")).slice(0, 20) : [];
  } catch { return []; }
}
export function remember(paths: string[]) {
  return Storage.setItem(key, JSON.stringify(paths));
}
