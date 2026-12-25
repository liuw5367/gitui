import type { Point, Size } from "nsh/types";

type ScrollPane = { setScrollOffset(offset: Point): void };
type Position = { offset: Point; contentSize: Size; size: Size };
// 程序化滚动后短暂忽略回声与过渡帧，避免比例换算在三栏之间来回推挤。
const ECHO_WINDOW = 150;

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
) {
  const panes = new Map<
    number,
    { node: ScrollPane; max: number; y: number; expected?: number; until: number; x: number }
  >();
  function attach(i: number, node: ScrollPane) {
    panes.set(i, { node, max: -1, until: 0, x: 0, y: 0 });
  }
  function scroll(i: number, e: Position) {
    const pane = panes.get(i);
    if (!pane) return;
    const now = Date.now();
    const max = Math.max(0, e.contentSize.height - e.size.height);
    const y = Math.min(max, Math.max(0, e.offset.y));
    const previous = pane.y,
      resize = pane.max !== max;
    pane.y = y;
    if (previous !== y) offset?.(i, y);
    pane.x = e.offset.x;
    pane.max = max;
    if (pane.expected !== undefined) {
      const echo = Math.abs(pane.expected - y) < 2;
      if (echo || now < pane.until) {
        if (echo) {
          pane.expected = undefined;
          pane.until = 0;
        }
        return;
      }
      pane.expected = undefined;
    }
    if (now < pane.until) return;
    pane.until = 0;
    if (resize || !max || Math.abs(previous - y) < 0.5) return;
    const rows = anchors(),
      step = height();
    for (const [j, other] of panes) {
      if (j === i || other.max <= 0) continue;
      const mapped =
        wrapped() || !rows.length
          ? (y / max) * other.max
          : mapLine(y / step, rows[i], rows[j]) * step;
      const target = y === 0 ? 0 : y === max ? other.max : Math.min(other.max, Math.max(0, mapped));
      if (Math.abs(other.y - target) < 0.5) continue;
      other.expected = target;
      other.until = now + ECHO_WINDOW;
      other.node.setScrollOffset({ x: other.x, y: target });
    }
  }
  function jump(index: number) {
    const rows = anchors();
    if (!rows.length) return;
    for (const [i, pane] of panes) {
      const y = Math.max(0, (rows[i][index * 2] - 2) * height());
      pane.expected = pane.max < 0 ? y : Math.min(y, pane.max);
      pane.node.setScrollOffset({ x: pane.x, y });
    }
  }
  return { attach, scroll, jump, clear: () => panes.clear() };
}
