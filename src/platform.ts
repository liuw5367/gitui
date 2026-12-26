import { platform } from "os";
export const windows = platform() === "windows";

// 仅处理宿主目录。Git 返回的仓库内文件名保持原样，避免改变路径语义。
export function hostPath(path: string, win = windows) {
  return win ? path.split("\\").join("/") : path;
}
export function absoluteFolder(path: string, win = windows) {
  if (!path || path.includes("\0")) return false;
  if (!win) return path.startsWith("/");
  const normalized = hostPath(path, true);
  // 盘符后必须有根斜杠；C:repo 是相对于该盘当前目录的路径。
  if (/^[a-z]:\//i.test(normalized)) return true;
  const [a, b, server, share] = normalized.split("/");
  return (
    a === "" &&
    b === "" &&
    !!server &&
    !!share &&
    !["?", ".", ".."].includes(server) &&
    ![".", ".."].includes(share)
  );
}
export const unsupported = "This feature is unavailable on Windows";
