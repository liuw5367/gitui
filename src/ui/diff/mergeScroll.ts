import type { Point, Size } from "nsh/types";

type ScrollPane = { setScrollOffset(offset: Point): void };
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
  function claim(i: number) {
    owner = i;
  }
  function suspend() {
    owner = -1;
  }
  function scroll(i: number, e: Position) {
    const pane = panes.get(i);
    if (!pane) return;
    const max = Math.max(0, e.contentSize.height - e.size.height);
    const y = Math.min(max, Math.max(0, e.offset.y));
    const previous = pane.y,
      resize = pane.max !== max;
    pane.y = y;
    pane.viewport = e.size.height;
    if (previous !== y) offset?.(i, y);
    pane.x = e.offset.x;
    pane.max = max;
    if (resize || !max || Math.abs(previous - y) < 0.5 || !enabled()) return;
    if (owner === undefined) owner = i;
    if (owner !== i) return;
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
    detach: (i: number) => panes.delete(i),
    clear: () => panes.clear(),
  };
}
