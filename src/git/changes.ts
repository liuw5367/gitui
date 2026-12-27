import type { Git } from "./executor";
import { changedPaths, status, withStats, type Change } from "./parse";
import { GitFailure } from "./executor";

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
// Changelists 只看 HEAD 与磁盘的净变化；真实索引仅用于识别新文件和冲突。
export async function workingChanges(git: Git, rows: Change[], snapshotHead?: string) {
  // 仅界面刷新传入本轮 commitState。写操作仍独立验证 HEAD 和工作树。
  if (snapshotHead !== undefined && rows.every((f) => f.source === "untracked")) return rows;
  let base = snapshotHead;
  if (base === undefined) {
    try {
      await git.run(["rev-parse", "--verify", "HEAD"]);
      base = "HEAD";
    } catch (error) {
      if (!(error instanceof GitFailure) || error.code !== 128) throw error;
    }
  }
  if (!base) base = (await git.run(["hash-object", "-t", "tree", "--stdin"], { input: "" })).trim();
  const raw = await git.run([
    "diff",
    ...diffFlags,
    "--ignore-submodules=dirty",
    "--name-status",
    "-z",
    base,
    "--",
  ]);
  const conflicts = rows.filter((f) => f.source === "conflict");
  const blocked = new Set(conflicts.map((f) => f.path));
  const net: Change[] = changedPaths(raw)
    .filter((f) => !blocked.has(f.path))
    .map((f) => ({ ...f, source: "work", baseline: base }));
  const known = new Map(net.map((f, i) => [f.path, i]));
  // 暂存删除后重新创建的文件是工作树中实际存在的文件，不能同时显示删除记录。
  for (const f of rows.filter((f) => f.source === "untracked")) {
    if (!known.has(f.path)) net.push(f);
    else {
      const i = known.get(f.path)!;
      if (net[i].status === "D") {
        // 当前索引已删除此路径，无法直接用普通 diff 读取净补丁；拒绝误把重建文件当新增。
        net[i] = { ...net[i], status: "M", netRecreated: true };
      }
    }
  }
  return [...conflicts, ...net];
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
      ...(rows[0].baseline ? [rows[0].baseline] : []),
      "--",
    ]);
    withStats(rows, data).forEach((row, i) => result.set(rows[i], row));
  }
  const fresh = files.filter((f) => f.source === "untracked" && !f.path.endsWith("/"));
  // 未跟踪项每个文件都需要一次独立 Git diff。大批量生成文件保留未知行数，提交预览按实际树统一统计。
  if (fresh.length > 200) return result.size ? files.map((f) => result.get(f) ?? f) : files;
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
  return result.size ? files.map((f) => result.get(f) ?? f) : files;
}
