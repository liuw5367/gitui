import type { Git } from "./executor";
import { status, withStats, type Change } from "./parse";

export const diffFlags = ["--no-ext-diff", "--no-textconv", "--no-color", "--find-renames"];
export async function changes(git: Git) {
  const data = await git.run([
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--ignore-submodules=dirty",
  ]);
  return status(data);
}
export async function statistics(git: Git, files: Change[]) {
  const result = new Map<Change, Change>();
  for (const source of ["index", "work"]) {
    const rows = files.filter((f) => f.source === source);
    if (!rows.length) continue;
    const data = await git.run([
      "diff",
      ...diffFlags,
      "--numstat",
      "-z",
      ...(source === "index" ? ["--cached"] : []),
      "--",
    ]);
    withStats(rows, data).forEach((row, i) => result.set(rows[i], row));
  }
  return files.map((f) => result.get(f) ?? f);
}
