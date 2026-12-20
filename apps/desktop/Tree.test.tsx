import { test, expect } from "nsh/test";
import { collapsedIds, rows } from "./src/ui/files/tree";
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

test("collapsed selection respects search and excludes conflicts", () => {
  const files = status("MM a/b.ts\0 M a/c.ts\0UU a/d.ts\0");
  const tree = rows([{title:"Changes",files}],"Tree","b.ts",new Set());
  expect(tree[1].members?.join(",")).toBe("index:a/b.ts,work:a/b.ts");
  expect(rows([{title:"Changes",files}],"Tree","",new Set(["group:Changes"]))[0].members?.length).toBe(3);
});

import { fileIcon, statusTone } from "./src/ui/files/appearance";
test("file types and status colors are independent", () => {
  const files = status(" M lib/App.tsx\0 M test.PNG\0D  README.md\0A  package.json\0");
  expect(files.map(fileIcon).join()).toBe("FileCode,FileImage,FileText,FileBraces");
  expect(files.map(f => statusTone(f.status)).join()).toBe("modified,modified,negative,positive");
});

test("read-only trees skip all checkbox membership lists", () => {
  const group = [{title:"Snapshot",files:status(" M src/nested/file.ts\0")}];
  const tree = rows(group,"Compact","",new Set(),false);
  expect(tree.length).toBe(3);
  expect(tree.some(r=>r.members!==undefined)).toBe(false);
});

test("collapse all matches every rendered directory including compact paths",()=>{
  const groups=[{title:"A",files:status(" M a/b/c.ts\0 M a/b/sub/d.ts\0 M a/x/e.ts\0")},
    {title:"B",files:status(" M z/a/b.ts\0")},{title:"Empty",files:[]}];
  for(const mode of ["List","Tree","Compact"] as const) {
    const expected=rows(groups,mode,"",new Set()).filter(row=>!row.file).map(row=>row.id);
    const ids=collapsedIds(groups,mode);
    expect([...ids].sort().join()).toBe(expected.sort().join());
    expect(rows(groups,mode,"",ids).length).toBe(2);
  }
});
