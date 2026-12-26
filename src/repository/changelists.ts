import * as Storage from "../settings/storage";
import type { Change } from "../git/parse";

export interface Lists {
  lists: { id: string; title: string }[];
  active: string;
  assignments: [string, string][];
  staging: boolean;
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
  for (const file of files) {
    if (file.source === "untracked" && previous.has(file.path)) {
      next.set(file.path, previous.get(file.path)!);
      continue;
    }
    if (file.source !== "work" && file.source !== "index") continue;
    const owner =
      next.get(file.path) ??
      previous.get(file.path) ??
      (file.status === "R" && file.oldPath ? previous.get(file.oldPath) : undefined) ??
      state.active;
    next.set(file.path, ids.has(owner) ? owner : "default");
  }

  return { ...state, assignments: [...next] };
}

export async function loadLists(root: string, staging = false) {
  const raw = await Storage.getItem("lists.v1:" + root);
  if (raw)
    try {
      const data: Lists = JSON.parse(raw);
      if (
        data.lists.some((l) => l.id === "default") &&
        data.lists.every((l) => typeof l.title === "string") &&
        data.assignments.every((a) => Array.isArray(a) && a.length === 2) &&
        typeof data.staging === "boolean"
      )
        return {
          ...data,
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
export function nextChange(active: Change, previous: Change[], rows: Change[]) {
  const same =
    rows.find((f) => f.source === active.source && f.path === active.path) ??
    rows.find((f) => f.path === active.path && f.source !== "conflict") ??
    rows.find((f) => f.status === "R" && f.oldPath === active.path);
  if (same || active.source === "conflict") return same;
  const index = previous.findIndex((f) => f.source === active.source && f.path === active.path);
  if (index < 0) return;
  const byPath = new Map(rows.filter((f) => f.source !== "conflict").map((f) => [f.path, f]));
  for (let i = index + 1; i < previous.length; i++) {
    const next = byPath.get(previous[i].path);
    if (next) return next;
  }
  for (let i = index - 1; i >= 0; i--) {
    const next = byPath.get(previous[i].path);
    if (next) return next;
  }
}
