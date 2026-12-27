import type { Commit } from "./parse";

export interface Lane {
  column: number;
  merge: boolean;
  // 与 incoming、outgoing 同序的目标提交，列号复用后不能据颜色判定关联路径。
  incomingIds: string[];
  outgoingIds: string[];
  incoming: number[];
  outgoing: number[];
}

// 活动列仍跟踪所有父提交。仅为可见列保留逐行的竖线坐标，避免宽分支图重复复制整行。
export function graph(
  items: Pick<Commit, "sha" | "parents">[],
  visible = 9,
  seed: string[] = [],
  boundary?: string[],
  firstParent = false,
) {
  const result = new Map<string, Lane>();
  const columns = new Map<string, number>();
  const lanes = seed.slice();
  let free = 0;
  lanes.forEach((id, i) => {
    if (id) columns.set(id, i);
  });
  while (lanes[free]) free++;
  function occupy(id: string, i: number) {
    columns.set(id, i);
    lanes[i] = id;
    while (lanes[free]) free++;
    return i;
  }
  function allocate(id: string) {
    return columns.get(id) ?? occupy(id, free);
  }
  for (const c of items) {
    const incoming: number[] = [];
    for (let i = 0; i < visible && i < lanes.length; i++) if (lanes[i]) incoming.push(i);
    const incomingIds = incoming.map((i) => lanes[i]);
    const column = allocate(c.sha);
    columns.delete(c.sha);
    lanes[column] = "";
    free = Math.min(free, column);
    if (c.parents.length && !columns.has(c.parents[0])) occupy(c.parents[0], column);
    const outgoingIds = firstParent ? c.parents.slice(0, 1) : c.parents;
    const outgoing = outgoingIds.map(allocate);
    result.set(c.sha, {
      column,
      incoming,
      outgoing,
      incomingIds,
      outgoingIds,
      merge: c.parents.length > 1,
    });
  }
  if (boundary) {
    while (lanes.length && !lanes[lanes.length - 1]) lanes.pop();
    for (const id of lanes) boundary.push(id);
  }
  return result;
}
