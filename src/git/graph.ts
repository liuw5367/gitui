import type { Commit } from "./parse";

export interface Lane {
  column: number;
  incoming: number[];
  outgoing: number[];
}

// 活动列仍跟踪所有父提交。仅为可见列保留逐行的竖线坐标，避免宽分支图重复复制整行。
export function graph(
  items: Pick<Commit, "sha" | "parents">[],
  visible = 9,
  seed: string[] = [],
  boundary?: string[],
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
    const column = allocate(c.sha);
    columns.delete(c.sha);
    lanes[column] = "";
    free = Math.min(free, column);
    if (c.parents.length && !columns.has(c.parents[0])) occupy(c.parents[0], column);
    const outgoing = c.parents.map(allocate);
    result.set(c.sha, { column, incoming, outgoing });
  }
  if (boundary) {
    while (lanes.length && !lanes[lanes.length - 1]) lanes.pop();
    for (const id of lanes) boundary.push(id);
  }
  return result;
}
