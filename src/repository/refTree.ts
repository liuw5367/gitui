import type { Ref } from "../git/refs";

interface Folder {
  children: Map<string, Folder>;
  refs: Ref[];
}
const folder = (): Folder => ({ children: new Map(), refs: [] });
type Row = { name: string; depth: number } & (
  | { ref: Ref; path?: never }
  | { path: string; ref?: never }
);

// 路径只决定侧栏层级。叶子保留完整引用，避免同名分支定位或操作到其他目录。
export function refRows(
  refs: Ref[],
  expanded: ReadonlySet<string>,
  group: string,
  searching: boolean,
  prefixLength = 0,
) {
  const root = folder();
  for (const ref of refs) {
    let node = root;
    const name = ref.name.slice(prefixLength);
    for (const part of name.split("/").slice(0, -1)) {
      if (!node.children.has(part)) node.children.set(part, folder());
      node = node.children.get(part)!;
    }
    node.refs.push(ref);
  }
  const rows: Row[] = [];
  function visit(node: Folder, parent: string, depth: number) {
    for (const [name, child] of [...node.children].sort(([a], [b]) => a.localeCompare(b))) {
      const path = parent + "/" + name;
      rows.push({ name, depth, path });
      if (searching || expanded.has(path)) visit(child, path, depth + 1);
    }
    for (const ref of node.refs.sort((a, b) => a.name.localeCompare(b.name)))
      rows.push({ name: ref.name.slice(ref.name.lastIndexOf("/") + 1), depth, ref });
  }
  visit(root, group, 0);
  return rows;
}
