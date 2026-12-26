import { rangeArgs } from "./range";
import { readPreview } from "./previewLimit";
import type { Git } from "./executor";
import type { Change, Commit } from "./parse";
import { comparison } from "./details";
import { diffFlags } from "./changes";

// 仅看第一个差异块之前的 Git 元数据，避免正文中的相同文字被当成文件状态。
export function describePatch(patch: string, status: string) {
  const split = patch.indexOf("\n@@ ");
  const header = (split < 0 ? patch : patch.slice(0, split)).split("\n");
  const value = (prefix: string) =>
    header.find((line) => line.startsWith(prefix))?.slice(prefix.length);
  const old = value("old mode "),
    next = value("new mode ");
  const mode =
    next ??
    value("new file mode ") ??
    value("deleted file mode ") ??
    value("index ")?.split(" ")[1];
  const info =
    old && next
      ? "Mode · " + old + " → " + next
      : mode === "120000"
        ? "Symbolic link · target"
        : mode === "160000"
          ? "Submodule · revision"
          : undefined;
  if (split >= 0) return { patch, info };
  if (header.some((line) => line.startsWith("Binary files ")))
    return { message: "Binary file", info };
  if (status === "R") return { message: "Renamed without text changes", info };
  if (info) return { message: info };
  if (value("new file mode ")) return { message: "Empty file · added" };
  if (value("deleted file mode ")) return { message: "Empty file · deleted" };
  return { message: "No text changes" };
}

export async function diff(git: Git, f: Change, commit: Commit | null, lines = 3, ignore = false) {
  if (f.netRecreated) return { message: "Use Staging mode for a deleted and recreated file." };
  if (f.binary) return { message: "Binary file" };
  if (f.source === "conflict") return { message: "Unresolved conflict" };
  if (f.path.includes("\uFFFD") || f.oldPath?.includes("\uFFFD"))
    return { message: "Cannot safely decode this path" };
  const base =
    f.source === "commit"
      ? f.range
        ? rangeArgs(f.range)
        : comparison(commit!)
      : f.source === "index"
        ? ["diff", "--cached"]
        : f.baseline
          ? ["diff", f.baseline]
          : ["diff"];
  const paths = f.oldPath ? [f.oldPath, f.path] : [f.path];
  const options = [
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--unified=" + lines,
    ...(ignore ? ["--ignore-all-space"] : []),
  ];
  const args =
    f.source === "untracked"
      ? [
          "diff",
          "--no-index",
          "--no-ext-diff",
          "--no-textconv",
          "--no-color",
          ...options,
          "--",
          "/dev/null",
          f.path,
        ]
      : [...base, ...diffFlags, "--patch", ...options, "--", ...paths];
  const result = await readPreview(git, args);
  if (result.text === undefined) return { message: result.message };
  const patch = result.text;
  if (patch.includes("\uFFFD")) return { message: "Non-UTF-8 content · preview unavailable" };
  return describePatch(patch, f.status);
}
