import { Storage } from "nsh";
import type { Change } from "../git/parse";

export interface Lists {
  lists: { id:string; title:string }[];
  active: string;
  assignments: [string,string][];
  staging: boolean;
}

export function defaults(): Lists {
  return { lists:[{id:"default",title:"Default Changelist"}], active:"default", assignments:[], staging:false };
}

export function reconcile(state: Lists, files: Change[]): Lists {
  const previous = new Map(state.assignments);
  const next = new Map<string,string>();
  const ids = new Set(state.lists.map(item => item.id));
  for (const file of files) {
    if (file.source !== "work" && file.source !== "index") continue;
    const owner = next.get(file.path) ?? previous.get(file.path) ?? (file.status === "R" && file.oldPath ? previous.get(file.oldPath) : undefined)
      ?? state.active;
    next.set(file.path, ids.has(owner) ? owner : "default");
  }
  // 默认分组不必为每个文件持久化一条记录，切换活动组时再固化已有归属。
  return {...state, assignments:[...next].filter(([,owner]) => owner !== "default" || state.active !== "default")};
}

export async function loadLists(root: string) {
  const raw = await Storage.getItem("lists.v1:" + root);
  if (raw) try {
    const data: Lists = JSON.parse(raw);
    if (data.lists.some(l => l.id === "default") && data.lists.every(l => typeof l.title === "string") &&
      data.assignments.every(a => Array.isArray(a) && a.length === 2) && typeof data.staging === "boolean")
      return data;
  } catch { /* 损坏的配置回退到默认分组。 */ }
  return defaults();
}
export function saveLists(root: string, data: Lists) {
  return Storage.setItem("lists.v1:" + root, JSON.stringify(data));
}
