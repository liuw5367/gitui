import type { Conflict } from "./conflicts";
import type { Git } from "./executor";
import type { Change, Commit } from "./parse";
import { shortSha } from "./parse";

export interface MediaSide {
  label: string;
  reduced?: boolean;
  size?: number;
  width?: number;
  height?: number;
  format?: string;
  src?: string;
  message?: string;
}
export interface Preview {
  conflict?: Conflict;
  patch?: string;
  text?: string;
  message?: string;
  info?: string;
  media?: MediaSide[];
  zoom?: number;
}

export function imagePath(path: string) {
  return (
    ["png", "jpeg", "jpg", "gif", "webp"].includes(path.split(".").pop()!.toLowerCase()) &&
    path.includes(".")
  );
}

type Target = { label: string; path: string; ref?: string; oid?: string };
export function targets(f: Change, revision: Commit | null): Target[] {
  if (f.object) return [{ label: shortSha(revision!.sha), path: f.path, oid: f.object }];
  const result: Target[] = [];
  if (f.range) {
    const side = (endpoint: typeof f.range.from, path: string) =>
      endpoint
        ? { label: endpoint.label, path, ref: endpoint.sha }
        : { label: "Working Tree", path };
    if (f.status !== "A") result.push(side(f.range.from, f.oldPath ?? f.path));
    if (f.status !== "D") result.push(side(f.range.to, f.path));
    return result;
  }
  if (f.status !== "A" && f.source !== "untracked") {
    const ref =
      f.source === "commit"
        ? revision?.parents[0]
        : f.source === "index"
          ? "HEAD"
          : (f.baseline ?? ":");
    if (ref)
      result.push({ label: ref === ":" ? "Index" : shortSha(ref), path: f.oldPath ?? f.path, ref });
  }
  if (f.status !== "D") {
    if (f.source === "commit")
      result.push({ label: shortSha(revision!.sha), path: f.path, ref: revision!.sha });
    else if (f.source === "index") result.push({ label: "Index", path: f.path, ref: ":" });
    else result.push({ label: "Working Tree", path: f.path });
  }
  return result;
}

async function side(
  git: Git,
  t: Target,
  mode: "size" | "fit" | "pair" | "image",
): Promise<MediaSide> {
  const { label, path, ref } = t;
  let oid = t.oid ?? "";
  if (ref) {
    const index = ref === ":";
    const record = await git.run(
      index ? ["ls-files", "--stage", "-z", "--", path] : ["ls-tree", "-z", ref, "--", path],
      { limit: 65536 },
    );
    const tab = record.indexOf("\t");
    if (tab < 0 || record.slice(tab + 1) !== path + "\0") return { label, message: "Unavailable" };
    const fields = record.slice(0, tab).split(" ");
    if (!fields[0].startsWith("100")) return { label, message: "Not a regular file" };
    oid = fields[index ? 1 : 2];
  }
  const { size, width, height, format, reduced, base64, message } = JSON.parse(
    await git.mediaInfo(path, oid, mode),
  );
  return {
    label,
    size,
    width,
    height,
    format,
    reduced,
    message,
    src: base64 ? "data:image/png;base64," + base64 : undefined,
  };
}

export async function imagePreview(
  git: Git,
  f: Change,
  revision: Commit | null,
  zoom = -1,
): Promise<Preview | undefined> {
  if (
    f.submodule ||
    f.mode === "120000" ||
    f.source === "conflict" ||
    f.path.includes("\uFFFD") ||
    f.oldPath?.includes("\uFFFD") ||
    !imagePath(f.path)
  )
    return;
  const media: MediaSide[] = [];
  // 顺序读取两侧以限制解码峰值。链接交还给普通 Git 补丁展示，不解析目标文件。
  const sides = targets(f, revision);
  const mode = zoom >= 0 ? "image" : sides.length === 2 ? "pair" : "fit";
  for (const target of sides) {
    const item = await side(git, target, mode);
    if (item.message === "Not a regular file") return;
    media.push(item);
  }
  return { media, zoom };
}

// 二进制只查询长度，不把对象内容传给文本控件。
export async function binaryDetails(
  git: Git,
  f: Change,
  revision: Commit | null,
): Promise<Preview> {
  const parts: string[] = [];
  for (const target of targets(f, revision)) {
    const { label, size } = await side(git, target, "size");
    if (size !== undefined) parts.push(label + " · " + size + " B");
  }
  return { message: "Binary file", info: parts.join(" → ") };
}
