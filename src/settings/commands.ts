import { cleanup, computed, keymap, signal } from "nsh";
import { actions, type Action } from "./actions";
import { settings } from "./store";
import { chinese } from "./i18n";
import type { MenuItem } from "nsh/desktop";

export type Command =
  | Action
  | "commitPush"
  | "stash"
  | "stashes"
  | "fetch"
  | "fetchAll"
  | "pull"
  | "pullRebase"
  | "push"
  | "force"
  | "create"
  | "merge"
  | "rebase"
  | "pick";
type Handler = {
  id: Command;
  run: () => void;
  enabled: () => boolean;
  when?: "always" | "auto" | "notEditing";
};
const handlers = signal<Handler[]>([]);
// 注册随组件销毁。版本比较覆盖普通 Diff 时，由最后挂载的视图处理导航。
export function command(
  id: Command,
  run: () => void,
  enabled = () => true,
  when?: Handler["when"],
) {
  // 菜单只订阅可用性变化，避免每次 Git 忙碌状态变化都重建原生菜单。
  const item = { id, run, enabled: computed(enabled), when };
  handlers.update((list) => [item, ...list]);
  cleanup(() => handlers.update((list) => list.filter((entry) => entry !== item)));
  return item.enabled;
}
// NSH 0.10.1 的 macOS 菜单会把带 Shift 的自定义组合误匹配到不带 Shift 的按键。
// 这些组合由 keymap 精确匹配，菜单只显示键位。普通组合保留原生快捷键列。
export function keyTitle(label: string, key?: string) {
  return key?.includes("shift+")
    ? { label: label + "    " + keymap.label(key) }
    : { label, shortcut: key || undefined };
}
export function menuItems(blocked: boolean) {
  return (id: Command, en?: string, zh?: string): MenuItem => {
    const handler = handlers().find((entry) => entry.id === id);
    const action = id in actions ? (id as Action) : null;
    const label = action ? actions[action][chinese() ? 2 : 1] : chinese() ? zh : en;
    return {
      ...keyTitle(label!, action ? settings().keys[action] : undefined),
      disabled: blocked || !handler?.enabled(),

      when: handler?.when,
      onSelect: () => {
        if (!blocked && handler && handlers().includes(handler) && handler.enabled()) handler.run();
      },
    };
  };
}
