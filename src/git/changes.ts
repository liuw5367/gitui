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
  const fresh = files.filter((f) => f.source === "untracked" && !f.path.endsWith("/"));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(fresh.length, 4) }, async () => {
      while (next < fresh.length) {
        const file = fresh[next++];
        try {
          const counts = await git.run([
            "diff",
            "--no-index",
            ...diffFlags,
            "--numstat",
            "-z",
            "--",
            "/dev/null",
            file.path,
          ]);
          const [added, deleted] = counts.split("\t", 2);
          if (added === "-" && deleted === "-") result.set(file, { ...file, binary: true });
          else if (
            added &&
            deleted &&
            Number.isSafeInteger(Number(added)) &&
            Number.isSafeInteger(Number(deleted))
          )
            result.set(file, { ...file, added: Number(added), deleted: Number(deleted) });
        } catch {
          // 文件在统计期间移走或不可读取时保留未知计数。
        }
      }
    }),
  );
  return files.map((f) => result.get(f) ?? f);
}
