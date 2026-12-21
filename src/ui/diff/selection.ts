import type { DiffHunk, DiffLineRange, DiffViewRef } from "nsh/base";
import { changed, type PartialPatch } from "../../git/partial";

// 一个原生 change 可能只占 Git @@ 块的一部分。替换需同时包含旧侧删除与新侧新增。
export function ranges(h: DiffHunk): DiffLineRange[] {
  const result: DiffLineRange[] = [];
  if (h.file !== 0) throw Error("Select a single file");
  if (h.oldLines) result.push({ side: "old", start: h.oldStart, end: h.oldStart + h.oldLines - 1 });
  if (h.newLines) result.push({ side: "new", start: h.newStart, end: h.newStart + h.newLines - 1 });
  return result;
}

export async function selectedIds(
  view: Pick<DiffViewRef, "lineInfo">,
  patch: PartialPatch,
  selection: DiffLineRange[],
) {
  const ids = new Set<number>();
  for (const { side, start, end } of selection) {
    const [first, last] = await Promise.all([view.lineInfo(side, start), view.lineInfo(side, end)]);
    const mismatch = "Diff coordinates changed. Select the changes again.";
    if (
      !first ||
      !last ||
      first.file !== 0 ||
      last.file !== 0 ||
      first.side !== side ||
      last.side !== side ||
      first.line !== start ||
      last.line !== end ||
      start < 0 ||
      end < start
    )
      throw Error(mismatch);
    // 内部索引按侧连续，文件行号在两个 @@ 块间可能跳跃。逐侧核对选区两端。
    let index = 0;
    scan: for (const block of patch.blocks) {
      for (const line of block.lines) {
        const number = side === "old" ? line.before : line.after;
        if (number === undefined) continue;
        if (
          (index === start && number !== first.number) ||
          (index === end && number !== last.number)
        )
          throw Error(mismatch);
        if (index >= start && index <= end && changed(line)) ids.add(line.id);
        if (++index > end) break scan;
      }
    }
    if (index <= end) throw Error(mismatch);
  }
  if (!ids.size) throw Error("Select added or deleted lines");
  return ids;
}

// DiffView 的行下标分别从两侧的首个补丁行开始计数。上下文同时占用左右下标。
export function editGroups(patch: PartialPatch, hunks: DiffHunk[]) {
  const old: number[] = [],
    next: number[] = [],
    all = new Set<number>();
  for (const block of patch.blocks)
    for (const line of block.lines) {
      if (line.before !== undefined) old.push(line.id);
      if (line.after !== undefined) next.push(line.id);
      if (changed(line)) all.add(line.id);
    }
  const groups = hunks.map((h) => [
    ...old.slice(h.oldStart, h.oldStart + h.oldLines),
    ...next.slice(h.newStart, h.newStart + h.newLines),
  ]);
  const ids = groups.flat();
  if (ids.length !== all.size || ids.some((id) => !all.delete(id)))
    throw Error("Diff coordinates changed. Refresh and select again.");
  return { groups, ids };
}
