import { expect, test } from "nsh/test";
import { discardPatch, partial, parsePatch, selectedPatch } from "../src/git/partial";
import { stagingLineMap, type DiffPart } from "../src/ui/diff/combined";

test("net diff keeps original edit order after staging changes at shifted lines", () => {
  const header = "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n";
  const display = parsePatch(header + "@@ -0,0 +1 @@\n+first\n@@ -8 +9 @@\n-old\n+last\n");
  const early = header + "@@ -0,0 +1 @@\n+first\n";
  const edit = (old: number, next: number) => header + `@@ -${old} +${next} @@\n-old\n+last\n`;
  function part(source: "index" | "work", patch: string): DiffPart {
    return { file: { path: "a", source, status: "M" }, patch };
  }
  const first = stagingLineMap(display, [part("index", early), part("work", edit(9, 9))]);
  expect([...first.values()].map((row) => row.part.file.source)).toEqual(["index", "work", "work"]);
  const second = stagingLineMap(display, [part("index", edit(8, 8)), part("work", early)]);
  expect([...second.values()].map((row) => row.part.file.source)).toEqual([
    "work",
    "index",
    "index",
  ]);
});

test("partially selected edits preserve the untouched source on each side", () => {
  const patch = parsePatch(
    "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n@@ -1,3 +1,3 @@\n keep\n-old\n+new\n end\n",
  );
  const rows = patch.blocks[0].lines;
  const add = selectedPatch(patch, new Set([rows[2].id]), false);
  expect(add.endsWith("@@ -1,3 +1,4 @@\n keep\n old\n+new\n end\n")).toBe(true);
  const undo = selectedPatch(patch, new Set([rows[1].id]), true);
  expect(undo.endsWith("@@ -1,4 +1,3 @@\n keep\n-old\n new\n end\n")).toBe(true);
});

test("discard restores the old side of a selected replacement", () => {
  const header = "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n";
  const patch = parsePatch(header + "@@ -1,4 +1,4 @@\n keep\n-old1\n-old2\n+new1\n+new2\n end\n");
  const rows = patch.blocks[0].lines;
  const result = discardPatch(patch, new Set([rows[4].id]));
  expect(result.endsWith("@@ -1,4 +1,4 @@\n keep\n new1\n-old2\n+new2\n end\n")).toBe(true);
  expect(discardPatch(patch, new Set([rows[1].id])).includes("-old1\n+new1\n new2\n")).toBe(true);
});

test("discard handles pure changes and rejects ambiguous partial replacements", () => {
  const header = "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n";
  for (const body of ["@@ -0,0 +1 @@\n+new\n", "@@ -1 +0,0 @@\n-old\n"]) {
    const patch = parsePatch(header + body);
    const result = discardPatch(patch, new Set([patch.blocks[0].lines[0].id]));
    expect(parsePatch(result).blocks[0].lines[0].raw).toBe(patch.blocks[0].lines[0].raw);
  }
  const patch = parsePatch(header + "@@ -1,2 +1,3 @@\n-a\n-b\n+x\n+y\n+z\n");
  const rows = patch.blocks[0].lines;
  expect(() => discardPatch(patch, new Set([rows[2].id]))).toThrow();
  expect(discardPatch(patch, new Set([rows[0].id, rows[1].id]))).toBe(
    header + "@@ -1,2 +1,3 @@\n-a\n-b\n+x\n+y\n+z\n",
  );
});

test("empty sides use the preceding line number in either direction", () => {
  const header = "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n";
  for (const body of ["@@ -0,0 +1,2 @@\n+a\n+b\n", "@@ -1,2 +0,0 @@\n-a\n-b\n"]) {
    const patch = parsePatch(header + body);
    const ids = new Set(patch.blocks[0].lines.map((line) => line.id));
    for (const reverse of [true, false])
      expect(selectedPatch(patch, ids, reverse)).toBe(header + body);
  }
});

import { ranges, selectedIds } from "../src/ui/diff/selection";

test("native ranges map both sides, skip context and check offsets after gaps", async () => {
  const patch = parsePatch(
    "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n@@ -4,3 +4,3 @@\n-a\n+b\n keep\n-c\n+d\n@@ -30 +30 @@\n-e\n+f\n",
  );
  const view = {
    lineInfo: async (side: "new" | "old", line: number) => ({
      file: 0,
      side,
      line,
      number: [4, 5, 6, 30][line],
    }),
  };
  const changes = async (selection: ReturnType<typeof ranges>) => {
    const ids = await selectedIds(view, patch, selection);
    return patch.blocks
      .flatMap((b) => b.lines)
      .filter((l) => ids.has(l.id))
      .map((l) => l.raw);
  };
  expect(
    await changes(
      ranges({ file: 0, index: 1, oldStart: 2, newStart: 2, oldLines: 1, newLines: 1 }),
    ),
  ).toEqual(["-c", "+d"]);
  expect(await changes([{ side: "new", start: 0, end: 3 }])).toEqual(["+b", "+d", "+f"]);
  expect(await changes([{ side: "old", start: 3, end: 3 }])).toEqual(["-e"]);
  await expect(changes([{ side: "old", start: 1, end: 1 }])).rejects.toThrow();
  await expect(changes([{ side: "new", start: 3, end: 4 }])).rejects.toThrow();
});

import { Git } from "../src/git/executor";
import { GitFailure } from "../src/git/executor";

test("discarding net lines unstages the file before changing the worktree", async () => {
  const preview =
    "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-old\n+new\n";
  const git = new Git(".");
  const writes: string[] = [];
  git.run = async (args) => {
    if (args[0] === "diff") {
      if (args.includes("--cached")) expect(args.slice(-2)).toEqual(["--", "a"]);
      return preview;
    }
    if (args[0] === "status") return "M  a\0M  b\0";
    if (args[0] === "rev-parse") {
      if (args.includes("--quiet")) throw new GitFailure("rev-parse", 1, "");
      return "head";
    }
    if (args[0] === "apply" && !args.includes("--check"))
      writes.push(args.includes("--cached") ? "index" : "worktree");
    return "";
  };
  await partial(
    git,
    { path: "a", source: "work", status: "M", baseline: "head" },
    preview,
    3,
    new Set(parsePatch(preview).blocks[0].lines.map((line) => line.id)),
    "Discard lines",
  );
  expect(writes).toEqual(["index", "worktree"]);
});

test("failed worktree discard restores the staged patch", async () => {
  const preview =
    "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-old\n+new\n";
  const git = new Git(".");
  const writes: string[] = [];
  git.run = async (args) => {
    if (args[0] === "diff") return preview;
    if (args[0] === "status") return "M  a\0";
    if (args[0] === "rev-parse") {
      if (args.includes("--quiet")) throw new GitFailure("rev-parse", 1, "");
      return "head";
    }
    if (args[0] === "apply" && !args.includes("--check")) {
      if (!args.includes("--cached")) throw Error("worktree changed");
      writes.push(args.includes("--reverse") ? "unstage" : "restore index");
    }
    return "";
  };
  await expect(
    partial(
      git,
      { path: "a", source: "work", status: "M", baseline: "head" },
      preview,
      3,
      new Set(parsePatch(preview).blocks[0].lines.map((line) => line.id)),
      "Discard lines",
    ),
  ).rejects.toThrow();
  expect(writes).toEqual(["unstage", "restore index"]);
});

test("stale preview stops before apply and final newline needs a whole block", async () => {
  const header = "diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n";
  const preview = header + "@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n";
  const block = parsePatch(preview).blocks[0];
  const ids = new Set([block.lines[0].id]);
  expect(() => selectedPatch(parsePatch(preview), ids, false)).toThrow();
  const git = new Git(".");
  const calls: string[] = [];
  git.run = async (args) => {
    calls.push(args[0]);
    return preview.replace("+new", "+later");
  };
  await expect(
    partial(git, { path: "a", source: "work", status: "M" }, preview, 3, ids, "Stage lines"),
  ).rejects.toThrow();
  expect(calls).toEqual(["diff"]);
});

test("index paths resembling app temporary names cannot authorize an index write", async () => {
  const git = new Git(".", undefined, true);
  let error = "";
  try {
    await git.run(["write-tree"], { indexFile: "/tmp/gitui-partial-other/index" });
  } catch (e) {
    error = String(e);
  }
  expect(error).toBe("Error: Unexpected temporary index");
});
