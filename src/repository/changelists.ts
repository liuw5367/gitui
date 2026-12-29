import * as Storage from "../settings/storage";
import type { Change } from "../git/parse";

export interface Lists {
  lists: { id: string; title: string; description?: string }[];
  active: string;
  assignments: [string, string][];
  staging: boolean;
  hunks?: import("./hunkLists").Assignment[];
}

export function defaults(): Lists {
  return {
    lists: [{ id: "default", title: "Changes" }],
    active: "default",
    assignments: [],
    staging: false,
  };
}

export function reconcile(state: Lists, files: Change[]): Lists {
  const previous = new Map(state.assignments);
  const next = new Map<string, string>();
  const ids = new Set(state.lists.map((item) => item.id));
  const active = ids.has(state.active) ? state.active : "default";
  for (const file of files) {
    // 冲突暂时显示在独立分组，解决后仍回到原任务。无有效归属的未跟踪文件保持未分类。
    if (file.source === "untracked" || file.source === "conflict") {
      const owner = previous.get(file.path);
      if (owner && ids.has(owner)) next.set(file.path, owner);
      continue;
    }
    if (file.source !== "work" && file.source !== "index") continue;
    const owner =
      next.get(file.path) ??
      previous.get(file.path) ??
      (file.status === "R" && file.oldPath ? previous.get(file.oldPath) : undefined) ??
      active;
    next.set(file.path, ids.has(owner) ? owner : "default");
  }

  return { ...state, active, assignments: [...next] };
}

export async function loadLists(root: string, staging = false) {
  const raw = await Storage.getItem("lists.v1:" + root);
  if (raw)
    try {
      const data: Lists = JSON.parse(raw);
      if (
        data.lists.some((l) => l.id === "default") &&
        new Set(data.lists.map((l) => l.id)).size === data.lists.length &&
        data.lists.every(
          (l) =>
            typeof l.id === "string" &&
            !!l.id &&
            (l.description === undefined || typeof l.description === "string") &&
            typeof l.title === "string" &&
            !!l.title.trim(),
        ) &&
        data.assignments.every(
          (a) => Array.isArray(a) && a.length === 2 && a.every((v) => typeof v === "string"),
        ) &&
        typeof data.staging === "boolean"
      )
        return {
          ...data,
          hunks: Array.isArray(data.hunks)
            ? data.hunks.filter(
                (a) =>
                  a &&
                  [a.path, a.branch, a.list, a.key].every((x) => typeof x === "string") &&
                  data.lists.some((l) => l.id === a.list),
              )
            : [],
          lists: data.lists.map((list) =>
            list.id === "default" ? { ...list, title: "Changes" } : list,
          ),
        };
    } catch {
      /* 损坏的配置回退到默认分组。 */
    }
  return { ...defaults(), staging };
}
export function saveLists(root: string, data: Lists) {
  return Storage.setItem("lists.v1:" + root, JSON.stringify(data));
}

// 同一路径优先，新名字要由 Git 明确识别为重命名。失效时在原位置之后找最近的存活文件。
export function nextChange(active: Change, previous: Change[], rows: Change[], staging = false) {
  const same =
    rows.find((f) => f.source === active.source && f.path === active.path) ??
    rows.find((f) => f.path === active.path && f.source !== "conflict") ??
    rows.find((f) => f.status === "R" && f.oldPath === active.path);
  if (
    active.source === "conflict" ||
    same?.source === active.source ||
    same?.oldPath === active.path
  )
    return same;
  const index = previous.findIndex((f) => f.source === active.source && f.path === active.path);
  if (index < 0) return same;
  // 整个文件移到另一组后，优先继续审查原组；部分暂存时仍停留在当前文件。
  if (staging) {
    const remaining = new Map(
      rows
        .filter(
          (f) => f.source !== "conflict" && (f.source === "index") === (active.source === "index"),
        )
        .map((f) => [f.path, f]),
    );
    for (const item of [...previous.slice(index + 1), ...previous.slice(0, index).reverse()]) {
      const next = remaining.get(item.path);
      if (next && next.source === item.source) return next;
    }
  }
  if (same) return same;
  // 暂存和未暂存可能各有一行。先找相同来源，避免 Git 返回顺序决定落在哪一侧。
  const byPath = new Map<string, Change>();
  const bySource = new Map<string, Change>();
  const renamed = new Map<string, Change>();
  for (const file of rows) {
    if (file.source === "conflict") continue;
    byPath.set(file.path, file);
    bySource.set(file.source + ":" + file.path, file);
    if (file.status === "R" && file.oldPath) renamed.set(file.oldPath, file);
  }
  const surviving = (file: Change) =>
    bySource.get(file.source + ":" + file.path) ?? byPath.get(file.path) ?? renamed.get(file.path);
  for (let i = index + 1; i < previous.length; i++) {
    const next = surviving(previous[i]);
    if (next) return next;
  }
  for (let i = index - 1; i >= 0; i--) {
    const next = surviving(previous[i]);
    if (next) return next;
  }
}
