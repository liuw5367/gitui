import { windows } from "../platform";
import type { Conflict } from "./conflicts";
import type { Git } from "./executor";
import type { Change, Commit } from "./parse";
import { shortSha } from "./parse";

export interface MediaSide {
  label: string;
  target?: Target;
  mode?: string;
  unchanged?: boolean;
  reduced?: boolean;
  size?: number;
  width?: number;
  height?: number;
  format?: string;
  src?: string;
  message?: string;
}
export interface Preview {
  sources?: Target[];
  binary?: MediaSide[];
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
    [
      "png",
      "jpeg",
      "jpg",
      "gif",
      "webp",
      "bmp",
      "ico",
      "icns",
      "tiff",
      "tif",
      "heic",
      "heif",
      "avif",
    ].includes(path.split(".").pop()!.toLowerCase()) && path.includes(".")
  );
}

// 外部打开只面向已知的媒体文件，任意二进制仍可另存为，避免执行仓库里的程序。
export function canOpenMedia(path: string) {
  return (
    imagePath(path) ||
    ["pdf", "mp4", "mov", "m4v", "mp3", "m4a", "wav", "aac", "flac", "ogg", "webm"].includes(
      path.split(".").pop()!.toLowerCase(),
    )
  );
}

export type Target = { label: string; path: string; ref?: string; oid?: string };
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
  previous?: MediaSide,
): Promise<MediaSide> {
  const { label, path } = t;
  let oid: string, permissions: string | undefined;
  try {
    const record = await targetRecord(git, t);
    oid = record.oid;
    permissions = record.permissions;
  } catch (error) {
    if (error instanceof Error && ["Unavailable", "Not a regular file"].includes(error.message))
      return { label, message: error.message };
    throw error;
  }
  // 相同 Git 对象共享一次解码。工作区路径没有稳定的对象 ID，必须重新读取。
  if (oid && previous?.target?.oid === oid)
    return {
      ...previous,
      label,
      target: { ...t, oid },
      mode: permissions ?? previous.mode,
      unchanged: true,
    };
  const { size, width, height, format, reduced, base64, message, access } = JSON.parse(
    await git.mediaInfo(path, oid, mode),
  );
  return {
    label,
    target: { ...t, oid: oid || undefined },
    mode: permissions ?? access,
    size,
    width,
    height,
    format: format ?? (path.includes(".") ? path.split(".").pop()!.toUpperCase() : undefined),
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
  return images(git, targets(f, revision), zoom);
}

export async function images(
  git: Git,
  sides: Target[],
  zoom: number,
): Promise<Preview | undefined> {
  if (windows) return sizes(git, sides);
  const media: MediaSide[] = [];
  // 顺序读取两侧以限制解码峰值。链接交还给普通 Git 补丁展示，不解析目标文件。

  const mode = zoom >= 0 ? "image" : sides.length === 2 ? "pair" : "fit";
  for (const target of sides) {
    const item = await side(git, target, mode, media[0]);
    if (item.message === "Not a regular file") return;
    if (item.unchanged) media.pop();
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
  return sizes(git, targets(f, revision));
}
export async function sizes(git: Git, sides: Target[]): Promise<Preview> {
  const parts: string[] = [];
  const lengths: number[] = [];
  const binary: MediaSide[] = [];
  for (const target of sides) {
    const item: MediaSide = await side(git, target, "size").catch(() => ({
      label: target.label,
      message: "Unavailable",
    }));
    binary.push(item);
    const { label, size } = item;
    if (size !== undefined) {
      lengths.push(size);
      parts.push(label + " · " + size + " B");
    } else parts.push(label + " · " + (item.message ?? "Unavailable"));
  }
  const delta = lengths[1] - lengths[0];
  return {
    binary,
    message: "Binary file",
    info:
      parts.join(" → ") +
      (lengths.length === 2 ? " (" + (delta > 0 ? "+" : "") + delta + " B)" : ""),
  };
}

// 版本比较和提交预览由调用方明确指定两侧，避免把待提交树误读为磁盘文件。
export async function comparePreview(
  git: Git,
  sides: Target[],
  zoom: number,
  read: () => Promise<Preview>,
): Promise<Preview> {
  if (sides.length && sides.every((item) => imagePath(item.path))) {
    const image = await images(git, sides, zoom);
    if (image) return image;
  }
  const data = await read();
  if (data.message === "Binary file") return sizes(git, sides).catch(() => data);
  return { ...data, sources: sides };
}

export async function targetObject(git: Git, t: Target) {
  return (await targetRecord(git, t)).oid;
}
async function targetRecord(git: Git, t: Target) {
  let permissions: string | undefined;
  const { path, ref } = t;
  let oid = t.oid ?? "";
  if (ref) {
    const index = ref === ":";
    const record = await git.run(
      index ? ["ls-files", "--stage", "-z", "--", path] : ["ls-tree", "-z", ref, "--", path],
      { limit: 65536 },
    );
    const tab = record.indexOf("\t");
    if (tab < 0 || record.slice(tab + 1) !== path + "\0") throw Error("Unavailable");
    const fields = record.slice(0, tab).split(" ");
    if (!fields[0].startsWith("100")) throw Error("Not a regular file");
    permissions = fields[0];
    oid = fields[index ? 1 : 2];
  }
  return { oid, permissions };
}
