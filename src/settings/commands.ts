import { cleanup, computed, keymap, signal } from "nsh";
import { actions, type Action } from "./actions";
import { settings } from "./store";
import { chinese } from "./i18n";
import type { MenuItem } from "nsh/desktop";

const gitLabels = {
  reflog: ["Show Reflog…", "查看引用日志 Reflog…"],
  commitPush: ["Commit and Push", "提交并推送"],
  fetch: ["Fetch", "抓取"],
  fetchAll: ["Fetch All", "抓取全部"],
  pull: ["Pull…", "拉取…"],
  pullRebase: ["Pull with Rebase…", "变基拉取…"],
  push: ["Push…", "推送…"],
  force: ["Force Push with Lease…", "带租约强制推送…"],
  stash: ["Stash Changes…", "储藏更改…"],
  stashes: ["Show Stashes", "显示储藏"],
  create: ["New Branch…", "新建分支…"],
  merge: ["Merge into Current…", "合并到当前分支…"],
  rebase: ["Rebase Current onto…", "将当前分支变基到…"],
  pick: ["Cherry-Pick…", "拣选提交…"],
} as const;
export type Command = Action | keyof typeof gitLabels;
function names(id: Command) {
  if (id in actions) {
    const [, en, zh] = actions[id as Action];
    return [en, zh];
  }
  return gitLabels[id as keyof typeof gitLabels];
}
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
  return (id: Command): MenuItem => {
    const handler = handlers().find((entry) => entry.id === id);
    const action = id in actions ? (id as Action) : null;
    const label = names(id)[chinese() ? 1 : 0];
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

// 打开前按菜单优先级取快照。弹层关闭后再次验证，避免执行已卸载或失效的操作。
export function actionChoices(close: () => void) {
  const list = handlers();
  return list
    .filter(
      (h, i) =>
        h.id !== "findAction" && list.findIndex((other) => other.id === h.id) === i && h.enabled(),
    )
    .map((h) => {
      const labels = names(h.id);
      const key = h.id in actions ? settings().keys[h.id as Action] : "";
      return {
        id: h.id,
        title: labels[chinese() ? 1 : 0],
        keywords: labels.join(" "),
        detail: key ? keymap.label(key) : "",
        run: () => {
          close();
          if (handlers().find((item) => item.id === h.id) === h && h.enabled()) h.run();
        },
      };
    });
}
