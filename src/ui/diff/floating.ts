import type { DiffHunkBounds } from "nsh/base";

export const barHeight = 30;

// NSH 返回内容坐标，滚动时只转换可见区域，不按固定行高推算折行位置。
export function visibleChanges(rows: DiffHunkBounds[], offset: number, height: number) {
  const result = [];
  for (const { index, bounds } of rows) {
    const top = bounds.origin.y - offset;
    if (top >= height) break;
    const bottom = top + bounds.size.height;
    if (bottom > 0) result.push({ index, top, bottom });
  }
  return result;
}

export type ChangeBox = ReturnType<typeof visibleChanges>[number];

// 优先用相邻上下文。相邻块太密时寻找最近的空隙，放不下时交给文件标题栏。
export function toolbarTop(rows: ChangeBox[], index: number, height: number) {
  const row = rows.find((r) => r.index === index);
  if (!row) return null;
  let start = 0,
    best = 0,
    distance = Infinity;
  function gap(end: number) {
    if (end - start < barHeight) return;
    const y = Math.max(start, Math.min(row!.top - barHeight, end - barHeight));
    const d = Math.max(row!.top - y - barHeight, y - row!.bottom, 0);
    if (d < distance) {
      best = y;
      distance = d;
    }
  }
  for (const box of rows) {
    gap(box.top);
    start = box.bottom;
  }
  gap(height);
  return distance === Infinity ? null : best;
}
