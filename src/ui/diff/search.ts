import type { DiffHunk } from "nsh/base";

// 原生差异块按两侧的补丁行分别编号。上下文同时占用左右下标，文件头不占行。
export function matchingChanges(patch: string, query: string, hunks: DiffHunk[]) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const old = new Set<number>(),
    next = new Set<number>(),
    context: number[] = [];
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
      if (line.slice(1).toLowerCase().includes(needle)) context.push(right);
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
  const changes = hunks.filter((hunk) => hunk.file === 0);
  const matched = new Set<number>();
  for (const hunk of changes) {
    if (matches(old, hunk.oldStart, hunk.oldLines) || matches(next, hunk.newStart, hunk.newLines))
      matched.add(hunk.index);
  }
  // NSH 可跳到修改块。上下文命中关联到新侧最近的修改块，同距时选后一个以显示前置上下文。
  let index = 0;
  for (const line of context) {
    while (index + 1 < changes.length && changes[index + 1].newStart <= line) index++;
    const before = changes[index],
      after = changes[index + 1];
    if (!before) break;
    const end = before.newStart + Math.max(0, before.newLines - 1);
    const nearest = after && after.newStart - line <= Math.max(0, line - end) ? after : before;
    matched.add(nearest.index);
  }
  return changes.filter((hunk) => matched.has(hunk.index)).map((hunk) => hunk.index);
}
