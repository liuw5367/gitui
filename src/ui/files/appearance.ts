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
