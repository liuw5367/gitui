import { fileQuery, recentFirst } from "../src/repository/QuickFile";
import { hiddenCount } from "../src/ui/files/tree";
import { test, expect, open } from "nsh/test";
import { toggleScope, collapsedIds, firstTextFile, rows } from "../src/ui/files/tree";
import { status } from "../src/git/parse";

test("changed files heading keeps full counts and line totals while filtering", () => {
  const files = status(" M a.ts\0 M b.ts\0").map((file, i) => ({
    ...file,
    added: i + 1,
    deleted: i + 3,
  }));
  const heading = rows(
    [{ title: "Changed files", heading: true, summary: true, files }],
    "Tree",
    "a.ts",
    new Set(),
    false,
  )[0];
  expect(heading.count).toBe(2);
  expect(heading.stats?.added).toBe(3);
  expect(heading.stats?.deleted).toBe(7);
});

test("changelist headings retain active state and omit unavailable line totals", () => {
  const files = status(" M a.ts\0 M b.ts\0");
  const heading = rows(
    [{ title: "Changes", listId: "default", active: true, summary: true, files }],
    "Tree",
    "",
    new Set(),
  )[0];
  expect(heading.count).toBe(2);
  expect(heading.active).toBe(true);
  expect(heading.stats).toBe(undefined);
});

test("tree chains stop at files and search preserves collapsed IDs", () => {
  const group = [
    { title: "Changes", files: status(" M a/b/c.ts\0 M a/b/sub/e.ts\0 M a/b/sub/f.ts\0") },
  ];
  const tree = rows(group, "Tree", "", new Set());
  expect(tree[1].title).toBe("a/b");
  expect(tree[2].title).toBe("sub");
  const hidden = new Set([tree[1].id]);
  expect(rows(group, "Tree", "", hidden).length).toBe(2);
  expect(rows(group, "Tree", "e.ts", hidden).at(-1)?.file?.path).toBe("a/b/sub/e.ts");
  expect(rows(group, "List", "", hidden).length).toBe(4);
  expect(rows(group, "Compact", "", new Set()).length).toBe(6);
});

test("collapsed selection respects search and excludes conflicts", () => {
  const files = status("MM a/b.ts\0 M a/c.ts\0UU a/d.ts\0");
  const tree = rows([{ title: "Changes", files }], "Tree", "b.ts", new Set());
  expect(tree[1].members?.join(",")).toBe("index:a/b.ts,work:a/b.ts");
  expect(
    rows([{ title: "Changes", files }], "Tree", "", new Set(["group:Changes"]))[0].members?.length,
  ).toBe(3);
});

import { fileIcon, statusLabel, statusTone } from "../src/ui/files/appearance";
test("file types and status colors are independent", () => {
  const files = status(" M lib/App.tsx\0 M test.PNG\0D  README.md\0A  package.json\0");
  expect(files.map(fileIcon).join()).toBe("FileCode,FileImage,FileText,FileBraces");
  expect(files.map((f) => statusTone(f.status)).join()).toBe("modified,modified,negative,positive");
  expect(statusLabel("?")).toBe("A");
  expect(statusTone("?")).toBe("positive");
});

test("read-only trees skip all checkbox membership lists", () => {
  const group = [{ title: "Snapshot", files: status(" M src/nested/file.ts\0") }];
  const tree = rows(group, "Compact", "", new Set(), false);
  expect(tree.length).toBe(3);
  expect(tree.some((r) => r.members !== undefined)).toBe(false);
});

test("collapse all matches every rendered directory including compact paths", () => {
  const groups = [
    { title: "A", files: status(" M a/b/c.ts\0 M a/b/sub/d.ts\0 M a/x/e.ts\0") },
    { title: "B", files: status(" M z/a/b.ts\0") },
    { title: "Empty", files: [] },
  ];
  for (const mode of ["List", "Tree", "Compact"] as const) {
    const expected = rows(groups, mode, "", new Set())
      .filter((row) => !row.file && !row.root)
      .map((row) => row.id);
    const ids = collapsedIds(groups, mode);
    expect([...ids].sort().join()).toBe(expected.sort().join());
    expect(ids.has("group:A") || ids.has("group:B")).toBe(false);
    const collapsed = rows(groups, mode, "", ids);
    if (collapsed.filter((row) => row.root).length !== 2) throw Error("Root rows must stay");
    if (!collapsed.every((row) => row.root || row.depth === 1))
      throw Error(
        "Collapse all must only hide directory contents: " + collapsed.map((r) => r.title),
      );
  }
});

test("compact folders share one level and working directories start closed", () => {
  const groups = [
    {
      title: "Changes",
      files: status(" M a/aa/x\0 M a/ab/y\0 M b/ba/x\0 M b/bb/y\0 M c/z\0 M root\0"),
    },
  ];
  const visible = rows(groups, "Compact", "", new Set(), true, true);
  expect(
    visible
      .slice(1)
      .map((r) => r.title)
      .join(),
  ).toBe("a/aa,a/ab,b/ba,b/bb,c,root");
  expect(visible.slice(1).every((r) => r.depth === 1)).toBe(true);
  expect(
    rows(groups, "Tree", "", new Set(), true, true)
      .map((r) => r.title)
      .join(),
  ).toBe("Changes,a,b,c,root");
  expect(rows(groups, "Tree", "aa", new Set(), true, true).at(-1)?.title).toBe("x");
});

test("editor shows only root entries until each subdirectory is opened", () => {
  const group = [{ title: "Files", files: status(" M root.ts\0 M src/deep/child/inner.ts\0") }];
  const open = new Set<string>();
  const show = (filter = "") =>
    rows(group, "Tree", filter, open, false, true, false).map((row) => row.title);
  expect(show().join()).toBe("Files,src,root.ts");
  open.add("group:Files/src/");
  expect(show().join()).toBe("Files,src,deep,root.ts");
  expect(show("inner").join()).toBe("Files,src,deep,child,inner.ts");
  expect(show().join()).toBe("Files,src,deep,root.ts");
});

test("collapsed directories keep all selectable members with lazy traversal", () => {
  const files = status(" M src/a/f.ts\0 M src/a/g.ts\0 M src/b/h.ts\0 M README\0");
  const groups = [{ title: "Changes", files }];
  const open = new Set<string>();
  const show = () => rows(groups, "Tree", "", open, true, true, false);
  expect(show().map((row) => row.title)).toEqual(["Changes", "src", "README"]);
  expect(show()[1].members?.length).toBe(3);
  open.add("group:Changes/src/");
  expect(show().map((row) => row.title)).toEqual(["Changes", "src", "a", "b", "README"]);
  expect(show()[2].members?.length).toBe(2);
  expect(rows(groups, "Compact", "", open, true, true)[1].members?.length).toBe(2);
});

test("automatic preview follows tree order even with binary folders and root files", () => {
  const files = status(
    " M README\0 M a/z.ts\0 M a/a/b.ts\0 M a/a/a.ts\0 M b/a.ts\0 M a-x/b.ts\0 M a/aaa.ts\0",
  );
  for (let i = 0; i <= files.length; i++) {
    const expected = rows([{ title: "Commit", files }], "Tree", "", new Set(), false).find(
      (r) => r.file && !r.file.binary,
    )?.file;
    expect(firstTextFile(files)?.path).toBe(expected?.path);
    if (expected) expected.binary = true;
  }
});

test("refreshing changes keeps expanded folders", async () => {
  const app = await open("./FileTreePreview.tsx", {
    platform: "macos",
    width: 600,
    height: 500,
  });
  expect(app.texts()).not.toContain("leaf.ts");
  await app.press("src/deep");
  await app.waitFor("leaf.ts");
  await app.press("Refresh changes");
  await app.wait(50);
  expect(app.texts()).toContain("leaf.ts");
});

test("keyboard inclusion cannot reach filtered or conflicting selections", () => {
  const files = status(" M a/x\0 M b/y\0UU a/z\0");
  const visible = rows([{ title: "Changes", files }], "List", "a/", new Set());
  const selected = new Set(["work:a/x", "work:b/y", "conflict:a/z"]);
  const { next, touched } = toggleScope(visible[1], visible, selected, new Set(["work:b/y"]));
  expect(touched.join()).toBe("work:a/x");
  expect(next.size).toBe(2);
  expect(toggleScope(visible[1], visible, selected, next).next.has("work:b/y")).toBe(true);
});

test("file search counts hidden selections across work and staging paths", () => {
  const group = [{ title: "Changes", files: status(" M a.ts\0 D b.ts\0?? c.ts\0UU d.ts\0") }];
  const checked = new Set(["work:a.ts", "work:b.ts"]);
  expect(hiddenCount(group, "a.ts", checked, false)).toBe(1);
  expect(hiddenCount(group, "", checked, false)).toBe(0);
  expect(hiddenCount(group, "a.", new Set(["index:a.ts"]), true)).toBe(0);
});

test("folded custom list retains its members and temporarily opens for searches", () => {
  const group = { title: "Task", listId: "23", custom: true, files: status(" M x.ts\0") };
  const folded = new Set(["group:23"]);
  const result = rows([group], "List", "", folded);
  expect(result.length).toBe(1);
  expect(result[0].members?.join()).toBe("work:x.ts");
  expect(rows([group], "List", "x", folded).length).toBe(2);
});

import { buttonGroups, fileActions, menuGroups } from "../src/ui/menu";
test("menus omit empty sections and place destructive file actions after common actions", () => {
  const divider = { type: "separator" } as const;
  const open = { label: "Open" },
    copy = { label: "Copy" },
    discard = { label: "Discard", destructive: true };
  expect(menuGroups([false, divider], [], [open, divider, divider], [null, copy, divider])).toEqual(
    [open, divider, copy],
  );
  expect(fileActions([open, divider, discard], [copy], [false])).toEqual([
    open,
    divider,
    copy,
    divider,
    discard,
  ]);
  expect(fileActions([], [], [false])).toEqual([]);
});

test("inline menu sections preserve command state and skip empty groups", () => {
  const move = { id: "move:one", label: "One", checked: true, disabled: true };
  const reset = { id: "reset", label: "Reset", destructive: true };
  const groups = buttonGroups([], [move], [], [reset], []);
  expect(groups.map((group) => group.items)).toEqual([[move], [reset]]);
  expect(groups.every((group) => group.inline)).toBe(true);
  expect(buttonGroups([], [])).toEqual([]);
});

import { navigationFiles } from "../src/ui/files/tree";
test("file navigation matches expanded files across filters, modes and groups", () => {
  const groups = [
    {
      title: "Changes",
      files: status(" M z\0 M a/z.ts\0 M a/a/deep.ts\0 M a/f.ts\0UU conflict.ts\0"),
    },
    { title: "Other", files: status("?? sub/other.ts\0?? dir/\0") },
  ];
  for (const mode of ["List", "Compact", "Tree"] as const)
    for (const query of ["", " .TS ", "deep", "missing"]) {
      const expected = rows(groups, mode, query, new Set(), false).flatMap((r) =>
        r.file && r.file.source !== "conflict" ? [r.file] : [],
      );
      expect(navigationFiles(groups, mode, query)).toEqual(expected);
    }
});

test("file headings do not add a directory level and repository folders start collapsed", () => {
  const groups = [
    {
      title: "Repository files",
      heading: true,
      files: status(" M README\0 M src/main.ts\0 M src/nested/file.ts\0"),
    },
  ];
  const expanded = rows(groups, "Tree", "", new Set(), false, false, false);
  expect(expanded.map((r) => r.title)).toEqual([
    "Repository files",
    "src",
    "nested",
    "file.ts",
    "main.ts",
    "README",
  ]);
  expect(expanded.map((r) => r.depth)).toEqual([0, 0, 1, 2, 1, 0]);
  expect(expanded[0].heading).toBe(true);
  expect(expanded[0].count).toBe(undefined);
  expect(expanded[0].open).toBe(undefined);

  const collapsed = rows(groups, "Tree", "", new Set(), false, true, false);
  expect(collapsed.map((r) => r.title)).toEqual(["Repository files", "src", "README"]);
  expect(collapsed.map((r) => r.depth)).toEqual([0, 0, 0]);
  const opened = rows(groups, "Tree", "", new Set([collapsed[1].id]), false, true, false);
  expect(opened.map((r) => r.title)).toEqual([
    "Repository files",
    "src",
    "nested",
    "main.ts",
    "README",
  ]);
  expect(opened[2].open).toBe(false);
});

import { folderSummaries } from "../src/ui/files/appearance";
test("folder summaries aggregate unique descendant changes with status priority", () => {
  const map = folderSummaries([
    { path: "src/app.ts", status: "M" },
    { path: "src/app.ts", status: "M" },
    { path: "src/lib/util.ts", status: "?" },
    { path: "src/lib/deep/x.ts", status: "D" },
    { path: "src-other/a.ts", status: "M" },
    { path: "clean/b.ts", status: "" },
    { path: "empty/", status: "?" },
    { path: "lib/x.ts", status: "U" },
    { path: "lib/y.ts", status: "M" },
    { path: "new/a.ts", status: "A" },
  ]);
  expect(map.get("src/")).toEqual({
    count: 3,
    tone: "modified",
    kinds: [
      { status: "M", count: 1 },
      { status: "A", count: 1 },
      { status: "D", count: 1 },
    ],
  });
  expect(map.get("src/lib/")).toEqual({
    count: 2,
    tone: "negative",
    kinds: [
      { status: "A", count: 1 },
      { status: "D", count: 1 },
    ],
  });
  expect(map.get("src/lib/deep/")?.count).toBe(1);
  expect(map.get("src-other/")?.count).toBe(1);
  expect(map.get("lib/")).toEqual({
    count: 2,
    tone: "negative",
    kinds: [
      { status: "M", count: 1 },
      { status: "U", count: 1 },
    ],
  });
  expect(map.get("new/")).toEqual({
    count: 1,
    tone: "positive",
    kinds: [{ status: "A", count: 1 }],
  });
  expect(map.has("clean/")).toBe(false);
  expect(map.has("empty/")).toBe(false);
});

test("quick open keeps literal colon paths and ignores deleted recent files", () => {
  const files = status(" M src/a.ts\0 M file:12\0");
  expect(fileQuery(files, "src/a.ts:42")).toEqual({ query: "src/a.ts", line: 42 });
  expect(fileQuery(files, "file:12").line).toBe(null);
  expect(fileQuery(files, "a:0").line).toBe(null);
  expect(recentFirst(files, ["missing", "file:12"])[0].path).toBe("file:12");
});
