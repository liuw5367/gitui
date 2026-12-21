import { cleanup, signal } from "nsh";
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
  const item = { id, run, enabled, when };
  handlers.update((list) => [item, ...list]);
  cleanup(() => handlers.update((list) => list.filter((entry) => entry !== item)));
}
export function menuItems(blocked: boolean) {
  return (id: Command, en?: string, zh?: string): MenuItem => {
    const handler = handlers().find((entry) => entry.id === id);
    const action = id in actions ? (id as Action) : null;
    const label = action ? actions[action][chinese() ? 2 : 1] : chinese() ? zh : en;
    return {
      label,
      disabled: blocked || !handler?.enabled(),
      shortcut: action ? settings().keys[action] || undefined : undefined,
      when: handler?.when,
      onSelect: () => {
        if (!blocked && handler && handlers().includes(handler) && handler.enabled()) handler.run();
      },
    };
  };
}
