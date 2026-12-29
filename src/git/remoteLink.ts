import { fullObjectId } from "./parse";

export function remoteLink(url: string, sha: string, path: string, start?: number, end = start) {
  if (!fullObjectId(sha) || !path || path.includes("\uFFFD")) return;
  // HTTPS 和 SSH 地址只提取主机与仓库路径，丢弃用户、密码和 SSH 端口。
  const uri = /^(https?|ssh):\/\/(?:[^/?#@\s]+@)?([\w.-]+)(:\d+)?\/([^?#\s]+)$/i.exec(url);
  // Git 常用的 user@host:group/repo.git 简写。
  const scp = /^(?:[\w.-]+@)?([\w.-]+):([^?#\s]+)$/.exec(url);
  const host = (uri?.[2] ?? scp?.[1])?.toLowerCase();
  const project = uri?.[4] ?? scp?.[2];
  if (!host || !project) return;
  const lab = host.split(".").includes("gitlab");
  if (!lab && host !== "github.com") return;
  const parts = (project.endsWith(".git") ? project.slice(0, -4) : project).split("/");
  if (parts.length < 2 || (!lab && parts.length !== 2)) return;
  // 仓库名称只接收常见字符，避免路径中的查询参数和用户信息进入剪贴板。
  if (parts.some((p) => !/^[-\w.]+$/.test(p) || p === "." || p === "..")) return;
  const segments = path.split("/");
  if (segments.some((s) => !s || s === "." || s === "..")) return;
  const port = uri && uri[1].toLowerCase() !== "ssh" ? (uri[3] ?? "") : "";
  const lines =
    start && end && start > 0 && end >= start
      ? "#L" + start + (end > start ? (lab ? "-" : "-L") + end : "")
      : "";
  return (
    "https://" +
    host +
    port +
    "/" +
    parts.join("/") +
    (lab ? "/-/blob/" : "/blob/") +
    sha +
    "/" +
    segments.map(encodeURIComponent).join("/") +
    lines
  );
}
