import { test, expect } from "nsh/test";
import { rows } from "./src/ui/files/tree";
import { status } from "./src/git/parse";

test("compact chains stop at files and search preserves collapsed IDs", () => {
  const group = [{title:"Changes",files:status(" M a/b/c.ts\0 M a/b/sub/e.ts\0 M a/b/sub/f.ts\0")}];
  const tree = rows(group, "Compact", "", new Set());
  expect(tree[1].title).toBe("a/b");
  expect(tree[2].title).toBe("sub");
  const hidden = new Set([tree[1].id]);
  expect(rows(group,"Compact","",hidden).length).toBe(2);
  expect(rows(group,"Compact","e.ts",hidden).at(-1)?.file?.path).toBe("a/b/sub/e.ts");
  expect(rows(group,"List","",hidden).length).toBe(4);
  expect(rows(group,"Tree","",new Set()).length).toBe(7);
});
