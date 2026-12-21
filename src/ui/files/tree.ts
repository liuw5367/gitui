import type { Change } from "../../git/parse";
export type Mode = "List" | "Tree" | "Compact";
export interface Group {
  custom?: boolean;
  title: string;
  files: Change[];
}
export interface Row {
  custom?: boolean;
  id: string;
  title: string;
  depth: number;
  parent?: string;
  members?: string[];
  count?: number;
  open?: boolean;
  file?: Change;
  folder?: string;
  directory?: string;
}
interface Dir {
  members: string[];
  path: string;
  dirs: Map<string, Dir>;
  files: Change[];
}
const dir = (path: string): Dir => ({ path, members: [], dirs: new Map(), files: [] });
export const identity = (f: Change) =>
  (f.revision ? f.revision.sha + ":" : "") + f.source + ":" + f.path;

function directoryTree(files: Change[], mode: Mode, selectable: boolean) {
  const root = dir("");
  for (const file of files) {
    if (mode === "List") {
      root.files.push(file);
      continue;
    }
    const member = selectable && file.source !== "conflict" ? identity(file) : undefined;
    const parts = file.path.split("/");
    let node = root;
    const folders = parts.slice(0, -1);
    // 紧凑模式按文件直接所在的目录分组，根目录文件仍在根层。
    const segments = mode === "Compact" && folders.length ? [folders.join("/")] : folders;
    for (const segment of segments) {
      if (!node.dirs.has(segment)) node.dirs.set(segment, dir(node.path + segment + "/"));
      node = node.dirs.get(segment)!;
      if (member) node.members.push(member);
    }
    node.files.push(file);
  }
  return root;
}

function displayDir(child: Dir, mode: Mode) {
  while (mode === "Tree" && !child.files.length && child.dirs.size === 1)
    child = child.dirs.values().next().value!;
  return child;
}

// 全部折叠只需要可见目录的标识，无需对文件排序、生成文件行或构造勾选集合。
export function collapsedIds(groups: Group[], mode: Mode) {
  const ids = new Set<string>();
  for (const group of groups) {
    if (!group.files.length) continue;
    const id = "group:" + group.title;
    ids.add(id);
    if (mode === "List") continue;
    function collect(node: Dir) {
      for (const entry of node.dirs.values()) {
        const child = displayDir(entry, mode);
        ids.add(id + "/" + child.path);
        collect(child);
      }
    }
    collect(directoryTree(group.files, mode, false));
  }
  return ids;
}

export function rows(
  groups: Group[],
  mode: Mode,
  search: string,
  closed: Set<string>,
  selectable = true,
  rootOnly = false,
  mergeChains = true,
) {
  const out: Row[] = [];
  const query = search.toLowerCase().trim();
  // 工作区异步加载新目录时同样默认折叠。此时集合记录手动展开的目录。
  const open = (key: string, directory = false) =>
    Boolean(query) || (directory && rootOnly ? closed.has(key) : !closed.has(key));
  for (const group of groups) {
    const files = !query
      ? group.files
      : group.files.filter((f) => f.path.toLowerCase().includes(query));
    if (!files.length) continue;
    const id = "group:" + group.title;
    out.push({
      id,
      custom: group.custom,
      title: group.title,
      depth: 0,
      members: selectable ? files.filter((f) => f.source !== "conflict").map(identity) : undefined,
      count: files.length,
      open: open(id),
    });
    if (!open(id)) continue;
    const root = directoryTree(files, mode, selectable);
    function walk(node: Dir, parent: string, depth: number) {
      for (let child of [...node.dirs.values()].sort((a, b) => a.path.localeCompare(b.path))) {
        if (mergeChains) child = displayDir(child, mode);
        const key = id + "/" + child.path;
        out.push({
          id: key,
          directory: child.path,
          members: selectable ? child.members : undefined,
          title: child.path.slice(node.path.length, -1),
          depth,
          parent,
          open: open(key, true),
        });
        if (open(key, true)) walk(child, key, depth + 1);
      }
      for (const file of node.files.sort((a, b) => a.path.localeCompare(b.path))) {
        const cut = file.path.lastIndexOf("/") + 1;
        const key = identity(file);
        out.push({
          id: key,
          members: !selectable || file.source === "conflict" ? undefined : [key],
          title: file.path.slice(cut),
          depth,
          parent,
          file,
          folder: mode === "List" ? file.path.slice(0, cut) : "",
        });
      }
    }
    walk(root, id, 1);
  }
  return out;
}
