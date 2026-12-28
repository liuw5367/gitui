import type { Tone } from "../../design/theme";
import type { IconName } from "../Icon";
import type { Change } from "../../git/parse";

const kinds = new Map<string, IconName>();
function register(icon: IconName, extensions: string) {
  for (const ext of extensions.split(" ")) kinds.set(ext, icon);
}
register("FileImage", "png jpg jpeg gif svg webp bmp ico icns heic tiff avif");
register("FileArchive", "zip tar gz bz2 xz 7z rar jar dmg");
register("FileMusic", "mp3 wav flac aac ogg");
register("FilePlay", "mp4 mov webm avi");
register("FileType", "ttf otf woff woff2");
register("FileSpreadsheet", "csv tsv xls xlsx sql");
register("FileLock", "lock");
register("FileText", "txt md mdx rst pdf doc docx rtf");
register("FileBraces", "json jsonc json5 geojson");
register(
  "FileCog",
  "yaml yml toml ini env conf plist properties editorconfig gitignore gitattributes",
);
register("FileTerminal", "sh bash zsh fish ps1 bat");
register("Palette", "css scss sass less");
register(
  "FileCode",
  "ts tsx js jsx mjs cjs vue html xml rs py java go swift rb php c h cpp hpp kt dart lua m mm cs",
);

export function fileIcon(file: Change): IconName {
  const name = file.path.split("/").pop()!.toLowerCase();
  if (["makefile", "dockerfile", "cmakelists.txt"].includes(name) || name.startsWith(".env."))
    return "FileCog";
  return kinds.get(name.split(".").pop()!) ?? (file.binary ? "FileDigit" : "File");
}

// 未跟踪的新文件在界面中按新增展示；内部 source 仍保留 untracked 以区分暂存行为。
export function statusLabel(status?: string) {
  return status === "?" ? "A" : (status ?? "");
}

export function statusTone(status?: string) {
  switch (status) {
    case "":
    case undefined:
      return "ink";
    case "A":
    case "?":
      return "positive";
    case "D":
    case "U":
      return "negative";
    case "M":
      return "modified";
    default:
      return "accent";
  }
}

export interface FolderSummary {
  count: number;
  tone: Tone;
  kinds: { status: string; count: number }[];
}

export function statusTitle(status: string) {
  switch (status) {
    case "M":
      return "Modified";
    case "A":
      return "Added";
    case "D":
      return "Deleted";
    case "R":
      return "Renamed";
    case "C":
      return "Copied";
    case "T":
      return "Type changed";
    case "U":
      return "Conflicts";
    default:
      return status;
  }
}

const summaryKinds = ["M", "A", "D", "R", "C", "T", "U"];
const modifiedKinds = ["M", "R", "C", "T"];

// 目录标记基于工作区文件树实际展示的行，同一路径只计一次，并累加到全部祖先目录。
export function folderSummaries(files: { path: string; status?: string }[]) {
  const unique = new Map<string, string>();
  for (const file of files) {
    if (!file.status || file.path.endsWith("/")) continue;
    unique.set(file.path, statusLabel(file.status));
  }
  const totals = new Map<string, Map<string, number>>();
  for (const [path, status] of unique) {
    for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) {
      const directory = path.slice(0, i + 1);
      let kinds = totals.get(directory);
      if (!kinds) totals.set(directory, (kinds = new Map()));
      kinds.set(status, (kinds.get(status) ?? 0) + 1);
    }
  }
  const result = new Map<string, FolderSummary>();
  for (const [directory, kinds] of totals) {
    let count = 0;
    for (const value of kinds.values()) count += value;
    const tone: Tone = kinds.has("U")
      ? "negative"
      : modifiedKinds.some((status) => kinds.has(status))
        ? "modified"
        : kinds.has("D")
          ? "negative"
          : kinds.has("A")
            ? "positive"
            : "accent";
    const ordered = [...kinds].sort(([a], [b]) => {
      const left = summaryKinds.indexOf(a);
      const right = summaryKinds.indexOf(b);
      return (left < 0 ? summaryKinds.length : left) - (right < 0 ? summaryKinds.length : right);
    });
    result.set(directory, {
      count,
      tone,
      kinds: ordered.map(([status, count]) => ({ status, count })),
    });
  }
  return result;
}
