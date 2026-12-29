import { platform } from "os";
const os = platform();
export const windows = os === "windows";
export const macos = os === "macos";

// 仅处理宿主目录。Git 返回的仓库内文件名保持原样，避免改变路径语义。
export function hostPath(path: string, win = windows) {
  return win ? path.split("\\").join("/") : path;
}
// 仅去掉 Git 输出的行尾，保留目录名中的空格。
export function gitPath(output: string, win = windows) {
  const line = output.endsWith("\n") ? output.slice(0, -1) : output;
  return hostPath(win && line.endsWith("\r") ? line.slice(0, -1) : line, win);
}

// 只用于宿主仓库去重与写保护。保留实际传给 Git 的路径和仓库内文件名。
export function repositoryKey(path: string, win = windows) {
  if (!win) return path;
  const normalized = hostPath(path, true).toLowerCase();
  // 折叠重复分隔符和末尾斜杠，同时保留 UNC 共享前缀与盘符根目录。
  const parts = normalized.split("/").filter(Boolean);
  if (normalized.startsWith("//")) return "//" + parts.join("/");
  return parts.length === 1 && normalized.endsWith("/") ? parts[0] + "/" : parts.join("/");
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

export const revealLabel = windows ? "Reveal in File Explorer" : "Reveal in Finder";
export const monoFamily = windows ? "Consolas" : "Menlo";
// 原始事件的 platform 是 Command 或 Windows 键，和 keymap 的 mod 含义不同。
export function primaryModifier(keys: { platform: boolean; control: boolean }, win = windows) {
  return win ? keys.control : keys.platform;
}

// 原生操作固定使用系统工具，不受用户配置的 Git 和 hooks 搜索路径影响。
export const macTools = { git: "/usr/bin/git", open: "/usr/bin/open", remove: "/bin/rm" } as const;
