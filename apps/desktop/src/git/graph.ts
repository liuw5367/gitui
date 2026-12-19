import type { Commit } from "./parse";

export interface Lane {
  column:number;
  incoming:number[];
  outgoing:number[];
}

// 每个活动列等待一个父提交。合并时分叉，父提交已占列时连回已有列。
export function graph(items: Pick<Commit,"sha"|"parents">[]) {
  const result = new Map<string,Lane>();
  const lanes: string[] = [];
  function allocate(id:string) {
    let i = lanes.indexOf(id);
    if (i < 0) {
      i = lanes.indexOf("");
      if (i < 0) i = lanes.length;
      lanes[i] = id;
    }
    return i;
  }
  for (const c of items) {
    const incoming = lanes.flatMap((id,i) => id ? [i] : []);
    const column = allocate(c.sha);
    lanes[column] = "";
    if (c.parents.length && !lanes.includes(c.parents[0])) lanes[column] = c.parents[0];
    const outgoing = c.parents.map(allocate);
    result.set(c.sha,{column,incoming,outgoing});
  }
  return result;
}
