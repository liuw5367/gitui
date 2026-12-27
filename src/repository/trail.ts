import { signal } from "nsh";
import type { HistoryQuery } from "../git/history";

// 仅持有标识和查询条件，避免将列表、文件内容和差异带入后退栈。
export interface Visit {
  query: HistoryQuery;
  comparisonOrigin?: Visit;
  range?: import("../git/range").Range | null;
  sha: string;
  top?: string;
  offset?: number;
  tab: string;
  path?: string;
  source?: string;
  picked?: string[];
  anchor?: string;
  hunk?: number;
  expanded?: boolean;
  listSlice?: string;
  tree?: boolean;
  full?: string;
}

export class Trail {
  private past: Visit[] = [];
  private future: Visit[] = [];
  back = signal(false);
  forward = signal(false);
  private sync() {
    this.back.set(!!this.past.length);
    this.forward.set(!!this.future.length);
  }
  record(from: Visit) {
    this.future = [];
    this.past.push(from);
    if (this.past.length > 50) this.past.shift();
    this.sync();
  }
  move(current: Visit, next: boolean) {
    const target = (next ? this.future : this.past).pop();
    if (target) (next ? this.past : this.future).push(current);
    this.sync();
    return target;
  }
  // 关闭编辑器已返回来源时，不让下一次后退再次落到同一条记录。
  consume(origin: Visit) {
    if (this.past.at(-1) !== origin) return false;
    this.past.pop();
    this.sync();
    return true;
  }
  clear() {
    this.past = [];
    this.future = [];
    this.sync();
  }
}
