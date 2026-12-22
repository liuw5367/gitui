import type { DiffHunk } from "nsh/base";

// 原生差异块按两侧的补丁行分别编号。上下文同时占用左右下标，文件头不占行。
export function matchingChanges(patch: string, query: string, hunks: DiffHunk[]) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const old = new Set<number>(),
    next = new Set<number>();
  let left = 0,
    right = 0,
    inside = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("@@ ")) {
      inside = true;
      continue;
    }
    if (!inside) continue;
    const kind = line[0];
    if (kind === " ") {
      left++;
      right++;
    } else if (kind === "-") {
      if (line.slice(1).toLowerCase().includes(needle)) old.add(left);
      left++;
    } else if (kind === "+") {
      if (line.slice(1).toLowerCase().includes(needle)) next.add(right);
      right++;
    }
  }
  const matches = (lines: Set<number>, start: number, count: number) => {
    for (let i = start; i < start + count; i++) if (lines.has(i)) return true;
    return false;
  };
  return hunks
    .filter(
      (hunk) =>
        hunk.file === 0 &&
        (matches(old, hunk.oldStart, hunk.oldLines) || matches(next, hunk.newStart, hunk.newLines)),
    )
    .map((hunk) => hunk.index);
}
