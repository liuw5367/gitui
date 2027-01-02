import { windows } from "../platform";
import type { KeyEvent } from "nsh/types";

export const actions = {
  settings: ["Application", "Settings", "设置", "mod+,"],
  open: ["Application", "Open repository", "打开仓库", "mod+shift+o"],
  switcher: ["Application", "Switch repository", "切换仓库", "mod+k"],
  refresh: ["Application", "Refresh repository", "刷新仓库", "mod+r"],
  reading: ["Application", "Focus reading", "专注阅读", "mod+shift+r"],
  sidebar: ["Application", "Toggle sidebar", "切换侧栏", "mod+1"],
  previousBranch: ["Application", "Switch to Previous Branch", "切回上一个分支", "mod+shift+b"],
  switchBranch: ["Application", "Switch branch", "切换分支", "mod+b"],
  reflog: ["History", "Show Reflog", "查看引用日志 Reflog", "mod+alt+l"],
  terminal: ["Application", "Terminal", "终端", windows ? "mod+`" : "ctrl+`"],
  activity: ["Application", "Git Console", "Git 控制台", "mod+shift+l"],
  changes: ["Application", "Show changes panel", "打开更改面板", "mod+2"],
  branches: ["Application", "Show branches panel", "打开分支面板", "mod+3"],
  files: ["Application", "Show files panel", "打开文件面板", "mod+shift+1"],
  details: ["Application", "Show commit details", "显示提交详情", "mod+shift+2"],
  findAction: ["Application", "Find Action", "查找操作", "mod+p"],
  repositorySearch: ["Application", "Search in Repository", "仓库全文搜索", "mod+shift+f"],
  quickFile: ["Application", "Quick open", "快速打开", "mod+o"],
  snapshot: ["Application", "Show Files", "显示 Files", "mod+4"],
  searchHistory: ["History", "Search commits", "搜索提交", "mod+l"],
  historyBack: ["History", "History back", "历史后退", windows ? "mod+shift+[" : "mod+ctrl+["],
  historyForward: [
    "History",
    "History forward",
    "历史前进",
    windows ? "mod+shift+]" : "mod+ctrl+]",
  ],
  commit: ["Commit", "Commit checked files", "提交所选文件", "mod+enter"],
  recentTab: ["Editor", "Switch to Recent Tab", "切换最近标签", windows ? "" : "ctrl+tab"],
  reopenTab: ["Editor", "Reopen Closed Tab", "重新打开关闭的标签", "mod+shift+t"],
  save: ["Editor", "Save file", "保存文件", "mod+s"],
  previousFile: ["Diff viewer", "Previous File", "上一个文件", windows ? "" : "mod+shift+["],
  nextFile: ["Diff viewer", "Next File", "下一个文件", windows ? "" : "mod+shift+]"],
  previous: ["Diff viewer", "Previous Change", "上一处变更", "mod+["],
  next: ["Diff viewer", "Next Change", "下一处变更", "mod+]"],
  previousConflict: ["Merge", "Previous conflict", "上一个冲突", "mod+alt+["],
  nextConflict: ["Merge", "Next conflict", "下一个冲突", "mod+alt+]"],
} as const;
export type Action = keyof typeof actions;
export type Bindings = Record<Action, string>;
export const ids = Object.keys(actions) as Action[];
export const defaultKeys = Object.fromEntries(ids.map((id) => [id, actions[id][3]])) as Bindings;
const reserved = new Set([
  "mod+q",
  "mod+w",
  "mod+h",
  "mod+m",
  "mod+shift+m",
  "mod+ctrl+f",
  "mod+alt+h",
  "mod+shift+d",
  "mod+c",
  "mod+x",
  "mod+v",
  "mod+a",
  "mod+z",
  "mod+shift+z",
  "mod+f",
  "mod+shift+v",
  "mod+tab",
  "mod+space",
]);
const modifiers = ["mod", "ctrl", "alt", "shift"];
const punctuation: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
  Period: ".",
  Comma: ",",
  Slash: "/",
  Minus: "minus",
  Equal: "plus",
  Semicolon: ";",
  Quote: "'",
  Backslash: "\\",
  Backquote: "`",
};
const keys = new Set([
  ...Object.values(punctuation),
  ..."abcdefghijklmnopqrstuvwxyz0123456789",
  "enter",
  "space",
  ...Array.from({ length: 20 }, (_, i) => "f" + (i + 1)),
]);

export function allowed(combo: string) {
  if (combo === "ctrl+tab" && !windows) return true;
  const parts = combo.split("+");
  const k = parts.pop()!;
  if (!keys.has(k) || reserved.has(combo)) return false;
  if (parts.join("+") !== modifiers.filter((m) => parts.includes(m)).join("+")) return false;
  // 普通打字、输入法和常用系统编辑按键留给原生控件。
  return parts.includes("mod") || parts.includes("ctrl") || (k.startsWith("f") && k.length > 1);
}
export function recorded(e: Pick<KeyEvent, "key" | "code" | "modifiers">, win = windows) {
  const { platform, control, alt, shift } = e.modifiers;
  // Windows 的 AltGr 可能同时带 Ctrl 和 Alt，输入字符时不应录成快捷键。
  if (win && (platform || e.modifiers.altGraph)) return "";
  const prefix = modifiers.filter(
    (_, i) => [win ? control : platform, !win && control, alt, shift][i],
  );
  const k = e.code.startsWith("Key")
    ? e.code.slice(3)
    : e.code.startsWith("Digit")
      ? e.code.slice(5)
      : punctuation[e.code] || (e.key === " " ? "space" : e.key);
  return [...prefix, k.toLowerCase()].join("+");
}
// Files 只接收未被用户分配的按键，菜单提示和聚焦捕获共用同一份映射。
export function workingFileKeys(keys: Bindings) {
  const assigned = Object.values(keys);
  const entries: [import("../git/fileOperation").Operation, string][] = [
    ["Rename…", "f2"],
    ["Duplicate…", "mod+d"],
    ["Move to Trash…", "mod+backspace"],
  ];
  return new Map(entries.filter(([, key]) => !assigned.includes(key)));
}

// 旧版持久化整张键表。仅移除旧默认值，保留改键和显式解绑。
export function upgradeKeys(value?: Partial<Bindings>) {
  const keys = { ...value };
  const previous = {
    open: "mod+o",
    quickFile: "mod+p",
    findAction: "mod+shift+a",
    repositorySearch: "mod+alt+f",
    searchHistory: "mod+shift+f",
  };
  for (const id of Object.keys(previous) as (keyof typeof previous)[])
    if (keys[id] === previous[id]) delete keys[id];
  return parseKeys(keys);
}

export function parseKeys(value?: Partial<Bindings>): Bindings {
  const result = {
    ...defaultKeys,
    ...Object.fromEntries(
      ids.filter((id) => typeof value?.[id] === "string").map((id) => [id, value![id]]),
    ),
  };
  // 升级时保留已有的自定义绑定，冲突的新默认键留空。
  const saved = new Set(ids.map((id) => value?.[id]).filter(Boolean));
  for (const id of [
    "open",
    "previousFile",
    "nextFile",
    "sidebar",
    "reading",
    "switchBranch",
    "previousBranch",
    "terminal",
    "reflog",
    "activity",
    "changes",
    "branches",
    "files",
    "details",
    "findAction",
    "quickFile",
    "repositorySearch",
    "recentTab",
    "reopenTab",
    "snapshot",
    "searchHistory",
    "historyBack",
    "historyForward",
  ] as const) {
    if (value?.[id] === undefined && saved.has(result[id])) result[id] = "";
  }
  const assigned = ids.map((id) => result[id]).filter(Boolean);
  return assigned.every(allowed) && new Set(assigned).size === assigned.length
    ? result
    : defaultKeys;
}
