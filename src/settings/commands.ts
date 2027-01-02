import { revealLabel, windows } from "../platform";
import { cleanup, computed, keymap, signal } from "nsh";
import { actions, type Action } from "./actions";
import { settings } from "./store";
import { chinese } from "./i18n";
import type { MenuItem } from "nsh/desktop";

const gitLabels = {
  remoteLink: ["Copy Remote Link", "复制远程链接"],
  compareRevisions: ["Compare Revisions…", "比较版本…"],
  openRepoFolder: ["Open repository path", "打开仓库目录"],
  openRepoTerminal: ["Open in Terminal", "在内嵌终端打开仓库"],
  openExternalTerminal: ["Open in External Terminal", "在外部终端打开仓库"],
  discardFile: ["Discard Current File Changes…", "丢弃当前文件更改…"],
  moveFile: ["Move Current File to Changelist…", "移动当前文件到变更列表…"],
  pickFile: ["Cherry-Pick Current File Changes…", "拣选当前文件更改…"],
  revertFile: ["Revert Current File Changes…", "还原当前文件更改…"],
  revealFile: [revealLabel, windows ? "在文件资源管理器中显示" : "在访达中显示"],
  openLine: ["Open Line in Editor", "在编辑器中打开当前行"],
  mergeSuggestion: ["Apply Merge Suggestion", "应用合并建议"],
  autoMerge: ["Auto Merge Current Block", "自动合并当前冲突块"],
  revertCommit: ["Revert Commit…", "还原提交…"],
  resetSoft: ["Reset (Soft)…", "软重置…"],
  resetMixed: ["Reset (Mixed)…", "混合重置…"],
  resetHard: ["Reset (Hard)…", "硬重置…"],
  fileHistory: ["Show File History", "显示文件历史"],
  blame: ["Annotate with Git Blame", "Git 逐行追溯"],
  findDiff: ["Find in Changes", "在差异中查找"],
  compareFile: ["Compare with Working Tree", "与工作区比较"],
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

const aliases: Partial<Record<Command, string>> = {
  discardFile: "rollback 回退",
  moveFile: "move to changelist",
  pickFile: "cherry pick",
  revertFile: "回退",
  mergeSuggestion: "auto merge 自动合并",
  pick: "cherry pick cherry-pick 摘取",
  revertCommit: "回退 撤销",
  resetSoft: "回退",
  resetMixed: "回退",
  resetHard: "回退",
  fileHistory: "追溯 log",
  blame: "作者 annotate",
  activity: "日志 console",
  switchBranch: "checkout 检出",
  reflog: "恢复 找回",
  stash: "暂存修改",
};
const requirements: Partial<Record<Command, [string, string]>> = {};
for (const id of ["pick", "resetSoft", "resetMixed", "resetHard", "revertCommit"] as const)
  requirements[id] =
    id === "pick"
      ? ["Select commits in History", "在历史中选择提交"]
      : ["Select one commit on a branch", "在分支上选择一个提交"];
for (const id of ["merge", "rebase"] as const)
  requirements[id] = ["Select another branch", "选择其他分支"];
for (const id of ["fileHistory", "compareFile", "blame", "findDiff"] as const)
  requirements[id] = ["Select a compatible file", "选择适用的文件"];
for (const id of ["commit", "commitPush"] as const)
  requirements[id] = [
    "Include changes and enter a commit message",
    "选择要提交的更改并填写提交信息",
  ];
for (const id of ["push", "pull", "pullRebase", "force"] as const)
  requirements[id] = [
    "Check the current branch, remote and pending operations",
    "检查当前分支、远程仓库及未完成操作",
  ];
for (const id of ["discardFile", "moveFile"] as const)
  requirements[id] = ["Select an eligible change in Changes", "在更改中选择适用的文件"];
let recent: Command[] = [];
// 打开前按菜单优先级取快照。弹层关闭后再次验证，避免执行已卸载或失效的操作。
export function actionChoices(close: () => void) {
  const list = handlers();
  return list
    .filter(
      (h, i) =>
        h.id !== "findAction" &&
        list.findIndex((other) => other.id === h.id) === i &&
        (h.enabled() || !!requirements[h.id]),
    )
    .sort((a, b) => recent.lastIndexOf(b.id) - recent.lastIndexOf(a.id))
    .map((h) => {
      const disabled = !h.enabled();
      const labels = names(h.id);
      const key = h.id in actions ? settings().keys[h.id as Action] : "";
      return {
        id: h.id,
        title: labels[chinese() ? 1 : 0],
        disabled,
        keywords:
          labels.join(" ") +
          " " +
          (aliases[h.id] ?? "") +
          (!disabled && key ? " " + keymap.label(key) : ""),
        detail: disabled ? requirements[h.id]![chinese() ? 1 : 0] : "",
        shortcut: !disabled && key ? key : undefined,
        run: () => {
          if (disabled) return;
          close();
          if (handlers().find((item) => item.id === h.id) === h && h.enabled()) {
            recent = [...recent.filter((id) => id !== h.id), h.id].slice(-10);
            h.run();
          }
        },
      };
    });
}
