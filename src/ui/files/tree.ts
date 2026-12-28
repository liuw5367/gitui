import type { Change } from "../../git/parse";
export type Mode = "List" | "Tree" | "Compact";
export interface FileTreeState {
  offset?: number;
  kind?: string;
  selected?: Set<string>;
  cursor?: string;
  anchor?: string;
  mode?: Mode;
  search?: string;
  rootOnly?: boolean;
  closed?: Set<string>;
  path?: string;
}
export interface Group {
  /** 标题不占用目录层级，子项从树的根层开始。 */
  heading?: boolean;
  summary?: boolean;
  listId?: string;
  active?: boolean;
  custom?: boolean;
  title: string;
  files: Change[];
}
export interface Row {
  heading?: boolean;
  stats?: { added: number; deleted: number };
  listId?: string;
  active?: boolean;
  custom?: boolean;
  id: string;
  title: string;
  depth: number;
  parent?: string;
  members?: string[];
  count?: number;
  open?: boolean;
  root?: boolean;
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
export const rowIdentity = (f: Change) =>
  f.listSlice ? sliceId(identity(f), f.listSlice) : identity(f);
export const sliceId = (id: string, list: string) => JSON.stringify([id, list]);
export const identity = (f: Change) =>
  (f.revision ? f.revision.sha + ":" : "") + f.source + ":" + f.path;

function directoryTree(
  files: Change[],
  mode: Mode,
  selectable: boolean,
  expanded?: (path: string) => boolean,
) {
  const root = dir("");
  for (const file of files) {
    if (mode === "List") {
      if (file.path.endsWith("/")) continue;
      root.files.push(file);
      continue;
    }
    const member = selectable && file.source !== "conflict" ? rowIdentity(file) : undefined;
    let node = root;
    const path = file.path;
    let end = mode === "Compact" ? path.lastIndexOf("/") : path.indexOf("/");
    // 无需合并目录时，只扫描到第一个折叠目录。勾选仍覆盖该目录下所有文件。
    while (end >= 0) {
      const segment = path.slice(node.path.length, end);
      let child = node.dirs.get(segment);
      if (!child) {
        child = dir(path.slice(0, end + 1));
        node.dirs.set(segment, child);
      }
      node = child;
      if (member) node.members.push(member);
      if (expanded && !expanded(node.path)) break;
      end = path.indexOf("/", end + 1);
    }
    if (end < 0 && !path.endsWith("/")) node.files.push(file);
  }
  return root;
}

function displayDir(child: Dir, mode: Mode) {
  while (mode === "Tree" && !child.files.length && child.dirs.size === 1)
    child = child.dirs.values().next().value!;
  return child;
}

export function groupKey(group: Group) {
  return "group:" + (group.listId === "default" ? group.title : (group.listId ?? group.title));
}

// 全部折叠只收起目录；根分组行代表树本身，始终保留展开，无需生成文件行或勾选集合。
export function collapsedIds(groups: Group[], mode: Mode) {
  const ids = new Set<string>();
  for (const group of groups) {
    if (!group.files.length) continue;
    const id = groupKey(group);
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

function byPath(a: { path: string }, b: { path: string }) {
  return a.path.localeCompare(b.path);
}
function matching(files: Change[], query: string) {
  return query ? files.filter((f) => f.path.toLowerCase().includes(query)) : files;
}
// 审查顺序与展开整棵树相同，但不创建目录行、成员集合和每个文件的展示对象。
export function reviewFiles(groups: Group[], mode: Mode, search: string) {
  const query = search.toLowerCase().trim();
  const result: Change[] = [];
  function visit(node: Dir) {
    for (const child of [...node.dirs.values()].sort(byPath)) visit(displayDir(child, mode));
    for (const file of node.files.sort(byPath)) if (file.source !== "conflict") result.push(file);
  }
  for (const group of groups) visit(directoryTree(matching(group.files, query), mode, false));
  return result;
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
    const files = matching(group.files, query);
    if (!files.length && !group.listId) continue;
    const id = groupKey(group);
    const members = selectable ? ([] as string[]) : undefined;
    let count = 0;
    for (const file of files) {
      if (!file.path.endsWith("/")) count++;
      if (members && file.source !== "conflict") members.push(rowIdentity(file));
    }
    out.push({
      id,
      listId: group.listId,
      active: group.active,
      custom: group.custom,
      title: group.title,
      depth: 0,
      heading: group.heading,
      members: group.heading ? undefined : members,
      count: group.heading ? undefined : count,
      stats:
        !group.heading &&
        group.summary &&
        files.some((f) => f.added !== undefined || f.deleted !== undefined)
          ? files.reduce(
              (sum, f) => ({
                added: sum.added + (f.added ?? 0),
                deleted: sum.deleted + (f.deleted ?? 0),
              }),
              { added: 0, deleted: 0 },
            )
          : undefined,
      open: !group.heading && files.length ? !group.custom || open(id) : undefined,
      root: true,
    });
    // 自定义列表折叠后保留标题和成员，仍可作为拖放目标。
    if (!files.length || (group.custom && !open(id))) continue;
    const prune = !query && (!mergeChains || mode === "Compact") && (rootOnly || closed.size > 0);
    const root = directoryTree(
      files,
      mode,
      selectable,
      prune ? (path) => open(id + "/" + path, true) : undefined,
    );
    function walk(node: Dir, parent: string, depth: number) {
      for (let child of [...node.dirs.values()].sort(byPath)) {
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
      for (const file of node.files.sort(byPath)) {
        const cut = file.path.lastIndexOf("/") + 1;
        const key = rowIdentity(file);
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
    walk(root, id, group.heading ? 0 : 1);
  }
  return out;
}

// 按 Tree 的“目录在前、同级按路径排序”选首个文本文件，避免仅为自动预览再构造整棵树。
export function firstTextFile(files: Change[]) {
  function before(a: string, b: string) {
    let offset = 0;
    while (true) {
      const i = a.indexOf("/", offset),
        j = b.indexOf("/", offset);
      if (i < 0 || j < 0) return i === j ? a.localeCompare(b) < 0 : i >= 0;
      const left = a.slice(0, i + 1),
        right = b.slice(0, j + 1);
      if (left !== right) return left.localeCompare(right) < 0;
      offset = i + 1;
    }
  }
  let first: Change | undefined;
  for (const file of files) {
    if (!file.binary && (!first || before(file.path, first.path))) first = file;
  }
  return first;
}

// 键盘批量操作和右键只取仍然可见的选中行。冲突行只能查看，不能参与勾选。
export function toggleScope(
  row: Row,
  visible: Row[],
  selected: Set<string>,
  checked: Set<string>,
  mixed?: Set<string>,
) {
  const touched =
    row.file && selected.has(row.id)
      ? visible.flatMap((item) => (item.file && selected.has(item.id) ? (item.members ?? []) : []))
      : (row.members ?? []);
  const clear = touched.every((id) => checked.has(id) && !mixed?.has(id));
  const next = new Set(checked);
  for (const id of touched)
    if (clear) next.delete(id);
    else next.add(id);
  return { next, touched };
}

export const fileFilters = [
  ["all", "All files", "所有文件"],
  ["M", "Modified", "已修改"],
  ["A", "Added", "新增"],
  ["D", "Deleted", "已删除"],
  ["R", "Renamed", "已重命名"],
  ["untracked", "Untracked Files", "未跟踪文件"],
  ["conflict", "Conflicts", "冲突"],
  ["included", "Included only", "只看已纳入"],
  ["excluded", "Excluded only", "只看未纳入"],
  ["partial", "Partially included", "部分纳入"],
] as const;
export function filterGroups(
  groups: Group[],
  kind: string,
  checked?: Set<string>,
  mixed?: Set<string>,
) {
  if (kind === "all") return groups;
  return groups.map((group) => ({
    ...group,
    files: group.files.filter((file) => {
      if (file.source === "conflict" || kind === "untracked" || kind === "conflict")
        return file.source === kind;
      const id = rowIdentity(file);
      if (kind === "partial") return mixed?.has(id);
      if (kind === "included" || kind === "excluded")
        return (!!checked?.has(id) || !!mixed?.has(id)) === (kind === "included");
      return file.source !== "untracked" && file.status === kind;
    }),
  }));
}

// 暂存与工作区同时修改时只显示工作区行，隐藏计数要按暂存路径对齐。
export function hiddenCount(
  groups: Group[],
  query: string,
  checked: Set<string>,
  staging: boolean,
) {
  const remaining = new Set(checked);
  const term = query.trim().toLowerCase();
  for (const group of groups)
    for (const file of group.files) {
      if (!term || file.path.toLowerCase().includes(term))
        remaining.delete(staging ? "index:" + file.path : rowIdentity(file));
    }
  return remaining.size;
}
