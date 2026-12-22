import { cleanup, signal } from "nsh";
import type { DiffStats, DiffViewRef } from "nsh/base";

type Mark = {
  index: number;
  top: number;
  height: number;
  tone: "positive" | "negative" | "modified";
};

// 每个 Viewer 只保留一个文件的位置。读取异步返回时可能已经换了文件。
export function navigation(fail: (message: string) => void) {
  const stats = signal<DiffStats>({ added: 0, deleted: 0, hunks: 0 });
  const current = signal<number | null>(null);
  const marks = signal<Mark[]>([]);
  let view: DiffViewRef | undefined;
  let timer: number | undefined;
  let location = "",
    anchor: number | null = null,
    offset = 0,
    geometry = "";
  let height = 0,
    content = 0,
    generation = 0,
    moving = 0;
  function reset() {
    clearTimeout(timer);
    view = undefined;
    generation++;
    marks.set([]);
    current.set(null);
    stats.set({ added: 0, deleted: 0, hunks: 0 });
    height = content = 0;
  }
  cleanup(reset);
  function attach(node: DiffViewRef, key: string, layoutKey = "") {
    reset();
    view = node;
    if (location !== key) {
      location = key;
      anchor = null;
      offset = 0;
    }
    // 同一补丁和排版恢复像素偏移。布局变化时使用修改块的位置重新定位。
    const sameGeometry = geometry === layoutKey;
    geometry = layoutKey;
    const token = generation;
    const restore = anchor,
      y = offset;
    void node
      .stats()
      .then((value) => {
        if (generation !== token) return;
        stats.set(value);
        if (sameGeometry && y) node.setScrollOffset({ x: 0, y });
        else if (restore !== null && value.hunks) node.goToHunk(Math.min(restore, value.hunks - 1));
        else if (y) node.setScrollOffset({ x: 0, y });
        schedule(true);
      })
      .catch((e) => {
        if (token === generation) fail(String(e));
      });
  }
  async function measure(node: DiffViewRef, token: number) {
    // 概览只为可滚动且差异数量有限的补丁生成，避免大文件创建大量按钮。
    if (content <= height || !height || stats().hunks > 150) return marks.set([]);
    const [bounds, changes] = await Promise.all([node.hunkBounds(), node.hunks()]);
    if (token !== generation || !content || content <= height) return;
    marks.set(
      bounds.map(({ index, bounds: b }) => {
        const change = changes[index];
        return {
          index,
          top: Math.min(height - 5, (b.origin.y * height) / content),
          height: Math.max(5, (b.size.height * height) / content),
          tone: !change?.oldLines ? "positive" : !change.newLines ? "negative" : "modified",
        };
      }),
    );
  }
  let dirty = false;
  function schedule(resize: boolean) {
    dirty ||= resize;
    clearTimeout(timer);
    const token = generation;
    timer = setTimeout(() => {
      const node = view;
      if (!node || token !== generation) return;
      const request = ++moving;
      void node
        .currentHunk()
        .then((index) => {
          if (generation === token && moving === request) current.set((anchor = index));
        })
        .catch(() => {});
      if (dirty) {
        dirty = false;
        void measure(node, token).catch(() => {
          if (generation === token) marks.set([]);
        });
      }
    }, 90);
  }
  function scroll(y: number, h: number, total: number) {
    const resize = height !== h || content !== total;
    if (!view) return;
    offset = y;
    height = h;
    content = total;
    schedule(resize);
  }
  async function jump(forward: boolean) {
    const node = view;
    if (!node) return;
    const request = ++moving;
    try {
      const index = await (forward ? node.nextHunk() : node.previousHunk());
      if (node === view && moving === request) current.set((anchor = index));
    } catch (e) {
      if (node === view) fail(String(e));
    }
  }
  function go(index: number) {
    if (!view || index >= stats().hunks) return;
    moving++;
    offset = 0;
    view.goToHunk(index);
    current.set((anchor = index));
  }
  return { attach, scroll, jump, go, current, stats, marks, reset };
}
