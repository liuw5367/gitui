import { computed, effect, keymap, signal } from "nsh";
import type { ListRef } from "nsh/types";

// 只移动候选项，输入焦点始终由搜索框持有。刷新排序后按稳定标识跟随。
export function listNavigation<T>(
  rows: () => T[],
  key: (item: T) => string,
  initial: () => string | undefined,
  composing: () => boolean = () => false,
) {
  const picked = signal<string | null>(null);
  const focused = signal(false);
  const active = computed(() => {
    const id = picked() ?? initial();
    return rows().find((item) => key(item) === id) ?? rows()[0];
  });
  let ref: ListRef | undefined,
    first = 0,
    last = -1;
  function reveal(item: T) {
    const index = rows().indexOf(item);
    if (index >= 0 && (index <= first || index >= last))
      ref?.scrollToIndex({ index, viewPosition: index <= first ? 0 : 1, animated: false });
  }
  function move(k: string) {
    if (k !== "ArrowDown" && k !== "ArrowUp") return;
    const all = rows();
    if (!all.length) return;
    const i = all.indexOf(active());
    const item = all[Math.max(0, Math.min(all.length - 1, i + (k === "ArrowDown" ? 1 : -1)))];
    picked.set(key(item));
    reveal(item);
  }
  // 原生输入框自行处理方向键；仅在搜索框有焦点且未组词时接管，失焦后恢复原生行为。
  effect(() => {
    if (!focused() || composing()) return;
    return keymap.bind(
      { down: () => move("ArrowDown"), up: () => move("ArrowUp") },
      { when: "always", forFocus: true, overFocused: true, repeat: true },
    );
  });
  return {
    active,
    onFocus: () => focused.set(true),
    onBlur: () => focused.set(false),
    bind(node: ListRef) {
      ref = node;
    },
    visible(items: { index: number }[]) {
      first = Infinity;
      last = -1;
      for (const { index } of items) {
        first = Math.min(first, index);
        last = Math.max(last, index);
      }
      if (!items.length) first = 0;
    },
    reset() {
      picked.set(null);
      first = 0;
      last = -1;
      ref?.scrollToOffset({ offset: 0, animated: false });
    },
    select(item: T) {
      picked.set(key(item));
    },
    move,
  };
}

// 原生输入框会先用 Esc 结束编辑。选择器在组词之外优先消费一次按键，避免继续关闭底层页面。
export function pickerEscape(close: () => void, visible = () => true) {
  const composing = signal(false);
  effect(() => {
    if (!visible()) {
      composing.set(false);
      return;
    }
    if (!composing()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });
  return composing;
}
