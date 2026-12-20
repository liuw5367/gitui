import type { Change } from "../../git/parse";
export type Mode = "List" | "Tree" | "Compact";
export interface Group { custom?: boolean; title: string; files: Change[] }
export interface Row {
  custom?: boolean; id: string; title: string; depth: number; parent?: string;
  members?: string[]; count?: number; open?: boolean; file?: Change; folder?: string;
}
interface Dir { members:string[]; path: string; dirs: Map<string, Dir>; files: Change[] }
const dir = (path: string): Dir => ({path, members:[], dirs: new Map(), files: []});
export const identity = (f: Change) => (f.revision ? f.revision.sha+":" : "") + f.source + ":" + f.path;

export function rows(groups: Group[], mode: Mode, search: string, closed: Set<string>, selectable=true) {
  const out: Row[] = [];
  const query = search.toLowerCase().trim();
  const open = (key: string) => Boolean(query) || !closed.has(key);
  for (const group of groups) {
    const files = !query ? group.files : group.files.filter(f => f.path.toLowerCase().includes(query));
    if (!files.length) continue;
    const id = "group:" + group.title;
    out.push({id, custom:group.custom, title: group.title, depth: 0, members: selectable ? files.filter(f => f.source !== "conflict").map(identity) : undefined, count: files.length, open: open(id)});
    if (!open(id)) continue;
    const root = dir("");
    for (const file of files) {
      if (mode==="List") { root.files.push(file); continue; }
      const parts = file.path.split("/");
      let node = root;
      for (const segment of parts.slice(0, -1)) {
        if (!node.dirs.has(segment)) node.dirs.set(segment, dir(node.path + segment + "/"));
        node = node.dirs.get(segment)!;
        if (selectable && file.source !== "conflict") node.members.push(identity(file));
      }
      node.files.push(file);
    }
    function walk(node: Dir, parent: string, depth: number) {
      for (let child of [...node.dirs.values()].sort((a,b) => a.path.localeCompare(b.path))) {
        while (mode === "Compact" && !child.files.length && child.dirs.size === 1)
          child = child.dirs.values().next().value!;
        const key = id + "/" + child.path;
        out.push({id: key, members:selectable ? child.members : undefined, title: child.path.slice(node.path.length, -1), depth, parent, open: open(key)});
        if (open(key)) walk(child, key, depth + 1);
      }
      for (const file of node.files.sort((a,b) => a.path.localeCompare(b.path))) {
        const cut = file.path.lastIndexOf("/") + 1;
        out.push({ id: identity(file), members:!selectable || file.source === "conflict" ? undefined : [identity(file)], title: file.path.slice(cut), depth, parent, file,
          folder: mode === "List" ? file.path.slice(0, cut) : "" });
      }
    }
    walk(root, id, 1);
  }
  return out;
}
