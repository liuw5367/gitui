import type { Point, Size } from "nsh/types";

type ScrollPane = { setScrollOffset(offset: Point): void; scrollOffset?(): Promise<Point> };
type Position = { offset: Point; contentSize: Size; size: Size };
// 用冲突块起止行作为对应点。中间行按比例映射，块外的公共上下文保持逐行对齐。
export function mapLine(line: number, from: number[], to: number[]) {
  let i = 0;
  while (i < from.length && from[i] <= line) i++;
  if (!i) return line;
  const a = from[i - 1],
    b = to[i - 1];
  if (i === from.length) return b + line - a;
  return b + ((line - a) * (to[i] - b)) / (from[i] - a);
}

export function mergeScroll(
  anchors: () => number[][],
  height: () => number,
  wrapped: () => boolean,
  offset?: (pane: number, y: number) => void,
  enabled: () => boolean = () => true,
) {
  // 只把真实输入交给主动栏。程序定位期间三栏回调都只能记录位置，不能反向驱动。
  let owner: number | undefined;
  const panes = new Map<
    number,
    { node: ScrollPane; max: number; y: number; x: number; viewport: number }
  >();
  function attach(i: number, node: ScrollPane) {
    panes.set(i, { node, max: -1, x: 0, y: 0, viewport: 0 });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let epoch = 0;
  function invalidate() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    epoch++;
  }
  function claim(i: number) {
    if (owner === i) return;
    invalidate();
    owner = i;
  }
  function suspend() {
    claim(-1);
  }
  function scroll(i: number, e: Position) {
    const pane = panes.get(i);
    if (!pane) return;
    const max = Math.max(0, e.contentSize.height - e.size.height);
    const y = Math.min(max, Math.max(0, e.offset.y));
    const previous = pane.y,
      resize = pane.max !== max || pane.viewport !== e.size.height;
    // 任意一栏重排都可能改变映射关系。丢弃旧读数，下一次真实滚动仍由原主动栏驱动。
    if (resize && pane.max >= 0) invalidate();
    pane.y = y;
    pane.viewport = e.size.height;
    if (previous !== y) offset?.(i, y);
    pane.x = e.offset.x;
    pane.max = max;
    if (resize || !max || Math.abs(previous - y) < 0.5 || !enabled()) return;
    if (owner === undefined) owner = i;
    if (owner !== i) return;
    // 原生控件可能合并同一帧的通知，回调坐标未必是最终位置。每帧只读主动栏，
    // 切换来源或程序导航后，旧请求即使稍后返回也不能再写入其他控件。
    if (!pane.node.scrollOffset) return sync(i, y, max);
    if (timer !== undefined) return;
    const generation = ++epoch;
    timer = setTimeout(async () => {
      timer = undefined;
      const current = await pane.node.scrollOffset?.().catch(() => undefined);
      if (
        !current ||
        generation !== epoch ||
        owner !== i ||
        panes.get(i) !== pane ||
        !enabled() ||
        pane.max <= 0
      )
        return;
      const actual = Math.min(pane.max, Math.max(0, current.y));
      if (pane.y !== actual) offset?.(i, actual);
      pane.y = actual;
      sync(i, actual, pane.max);
    }, 16);
  }
  function sync(i: number, y: number, max: number) {
    const rows = anchors(),
      step = height();
    for (const [j, other] of panes) {
      if (i === j || other.max <= 0) continue;
      const mapped =
        wrapped() || !rows.length
          ? (y / max) * other.max
          : mapLine(y / step, rows[i], rows[j]) * step;
      const target = y === 0 ? 0 : y === max ? other.max : Math.min(other.max, Math.max(0, mapped));
      if (Math.abs(other.y - target) >= 0.5) other.node.setScrollOffset({ x: other.x, y: target });
    }
  }
  function jump(index: number, onlyIfHidden = false) {
    suspend();
    const rows = anchors();
    if (!rows.length) return;
    for (const [i, pane] of panes) {
      const top = rows[i][index * 2] * height(),
        bottom = rows[i][index * 2 + 1] * height();
      if (onlyIfHidden && top >= pane.y && bottom <= pane.y + pane.viewport - height()) continue;
      const y = Math.max(0, top - Math.max(2 * height(), pane.viewport * 0.3));
      pane.node.setScrollOffset({ x: pane.x, y });
    }
  }
  return {
    attach,
    scroll,
    jump,
    claim,
    suspend,
    detach: (i: number) => {
      invalidate();
      panes.delete(i);
    },
    clear: () => {
      suspend();
      panes.clear();
    },
  };
}
