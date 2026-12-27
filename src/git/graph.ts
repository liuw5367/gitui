import type { Commit } from "./parse";

export interface Lane {
  column: number;
  merge: boolean;
  // 目标 SHA 描述拓扑。色号跟随第一父链，不能用色号或列号判断亲缘关系。
  incomingIds: string[];
  outgoingIds: string[];
  incoming: number[];
  outgoing: number[];
  tone: number;
  incomingTones: number[];
  join?: { column: number; tone: number; id: string };
  outgoingTones: number[];
}

export interface GraphBoundary {
  ids: string[];
  tones: number[];
}
export const emptyBoundary = (): GraphBoundary => ({ ids: [], tones: [] });

// 活动列仍跟踪所有父提交。仅为可见列保留逐行的竖线坐标，避免宽分支图重复复制整行。
export function graph(
  items: Pick<Commit, "sha" | "parents">[],
  visible = 9,
  seed = emptyBoundary(),
  boundary?: GraphBoundary,
  firstParent = false,
) {
  const result = new Map<string, Lane>();
  const columns = new Map<string, number>();
  const lanes = seed.ids.slice(),
    tones = seed.tones.slice();
  let free = 0;
  lanes.forEach((id, i) => {
    if (id) columns.set(id, i);
  });
  while (lanes[free]) free++;
  function occupy(id: string, i: number, tone: number) {
    columns.set(id, i);
    lanes[i] = id;
    tones[i] = tone;
    while (lanes[free]) free++;
    return i;
  }
  function start(id: string, i: number) {
    // 主线固定为蓝色，旁线以分叉点的目标为起点。避开相邻的活动线，即使列号复用也能分辨。
    let tone = 0;
    if (i) {
      for (let j = 0; j < id.length; j++) tone = (tone * 31 + id.charCodeAt(j)) % 7;
      tone++;
      while ((lanes[i - 1] && tones[i - 1] === tone) || (lanes[i + 1] && tones[i + 1] === tone))
        tone = (tone % 7) + 1;
    }
    return occupy(id, i, tone);
  }
  function fork(id: string, column: number) {
    const existing = columns.get(id);
    if (existing !== undefined) return existing;
    if (!lanes[column]) return start(id, column);
    // 优先选择相邻空列；避免仅为缩短一条线把节点推到画布外。翻页预计算也使用相同的搜索范围。
    for (let d = 1; d < 9; d++) {
      const right = column + d,
        left = column - d;
      if (right < 9 && !lanes[right]) return start(id, right);
      if (left >= 0 && left < 9 && !lanes[left]) return start(id, left);
    }
    return start(id, free);
  }
  // 淘汰页只推进边界。仍须处理全部父列及合流，但不建立随即丢弃的绘图数据。
  const boundaryOnly = visible === 0 && !!boundary;
  for (const c of items) {
    const incoming: number[] = [],
      incomingIds: string[] = [],
      incomingTones: number[] = [];
    for (let i = 0; i < visible && i < lanes.length; i++)
      if (lanes[i]) {
        incoming.push(i);
        incomingIds.push(lanes[i]);
        incomingTones.push(tones[i]);
      }
    const continued = columns.get(c.sha);
    const column = continued ?? start(c.sha, free);
    const tone = tones[column];
    columns.delete(c.sha);
    lanes[column] = "";
    free = Math.min(free, column);
    // 拓扑顺序常先列出旁支。若旁支已预占共同祖先，让它在此行下半段并回原来的主线。
    const parent = c.parents[0];
    const source = columns.get(parent);
    let join: Lane["join"];
    if (continued === 0 && source !== undefined && source > 0 && c.parents.length === 1) {
      join = { column: source, tone: tones[source], id: parent };
      lanes[source] = "";
      columns.delete(parent);
      free = Math.min(free, source);
    }
    if (parent && !columns.has(parent)) occupy(parent, column, tone);
    if (boundaryOnly) {
      if (!firstParent) for (let i = 1; i < c.parents.length; i++) fork(c.parents[i], column);
      continue;
    }
    const outgoingIds = firstParent && c.parents.length > 1 ? c.parents.slice(0, 1) : c.parents;
    const outgoing: number[] = [],
      outgoingTones: number[] = [];
    for (const id of outgoingIds) {
      const slot = fork(id, column);
      outgoing.push(slot);
      outgoingTones.push(tones[slot]);
    }
    result.set(c.sha, {
      column,
      tone,
      incoming,
      outgoing,
      incomingIds,
      outgoingIds,
      incomingTones,
      join,
      outgoingTones,
      merge: c.parents.length > 1,
    });
  }
  if (boundary) {
    while (lanes.length && !lanes[lanes.length - 1]) lanes.pop();
    boundary.ids = lanes;
    boundary.tones = tones.slice(0, lanes.length);
  }
  return result;
}

export interface GraphFocus {
  sha: string;
  index: number;
  parents: Set<string>;
  hover: boolean;
}
// 父线从焦点行向下延伸。其他提交即使指向同一祖先，也不属于焦点的出边。
export function focusedEdge(
  focus: GraphFocus | undefined,
  index: number,
  target: string,
  outgoing: boolean,
) {
  if (!focus) return false;
  if (target === focus.sha) return index <= focus.index;
  return focus.parents.has(target) && (outgoing ? index === focus.index : index > focus.index);
}
export function graphWidth(rows: Map<string, Lane>, limit: number) {
  let last = 0;
  for (const row of rows.values()) {
    last = Math.max(last, row.column);
    for (const col of row.incoming) last = Math.max(last, col);
    for (const col of row.outgoing) last = Math.max(last, col);
    if (last >= limit - 1) return 16 + 12 * (limit - 1);
  }
  return 16 + 12 * last;
}

// 仅压缩两端都有已加载邻居、没有其他入边的直线段。每段留一个真实提交作为阅读锚点。
export function linearRuns(
  rows: Pick<Commit, "sha" | "parents">[],
  lanes: Map<string, Lane>,
  keep: Set<string>,
) {
  const children = new Map<string, number>();
  for (const row of rows)
    for (const parent of row.parents) children.set(parent, (children.get(parent) ?? 0) + 1);
  const result: string[][] = [];
  let run: string[] = [];
  function flush() {
    if (run.length >= 5) result.push(run);
    run = [];
  }
  for (let i = 1; i + 1 < rows.length; i++) {
    const { sha, parents } = rows[i],
      lane = lanes.get(sha),
      above = rows[i - 1];
    if (
      run.length === 12 ||
      keep.has(sha) ||
      sha.startsWith("stash:") ||
      above.parents.length !== 1 ||
      above.parents[0] !== sha ||
      children.get(sha) !== 1 ||
      parents.length !== 1 ||
      parents[0] !== rows[i + 1].sha ||
      !lane ||
      lane.join ||
      lane.column !== lane.outgoing[0] ||
      lane.column >= 9 ||
      !lane.incomingIds.includes(sha)
    ) {
      flush();
      continue;
    }
    run.push(sha);
  }
  flush();
  return result;
}
