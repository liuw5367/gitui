import { test, expect } from "nsh/test";
import { graph, emptyBoundary } from "../src/git/graph";
import { shortSha, fullObjectId } from "../src/git/parse";

test("merge lanes converge on the same ancestor", () => {
  const map = graph([
    { sha: "m", parents: ["a", "b"] },
    { sha: "a", parents: ["r"] },
    { sha: "b", parents: ["r"] },
    { sha: "r", parents: [] },
  ]);
  expect(map.get("m")!.outgoing.join()).toBe("0,1");
  expect(map.get("b")!.outgoing.join()).toBe("0");
  expect(map.get("r")!.incoming.join()).toBe("0");
  expect(shortSha("123456789abc")).toBe("12345678");
});

import { treeEntries } from "../src/git/snapshot";
import { commits } from "../src/git/parse";

test("tree paths preserve whitespace and full object IDs", () => {
  const sha = "a".repeat(64);
  const c = commits([sha, "", "A", "a@example.invalid", "A", "1", "2", "title"].join("\0"))[0];
  const files = treeEntries(
    "100644 blob " + sha + "\tsrc/文\t件\n.txt\0" + "160000 commit " + sha + "\tchild\0",
    c,
  );
  expect(files[0].path).toBe("src/文\t件\n.txt");
  expect(files[0].object).toBe(sha);
  expect(shortSha(c.sha)).toBe("aaaaaaaa");
  expect(files[1].submodule).toBe(true);
});

test("graph bounds incoming paths without losing off-screen parents", () => {
  const items = Array.from({ length: 600 }, (_, i) => ({ sha: "s" + i, parents: ["p" + i] }));
  const data = graph([
    ...items,
    { sha: "p599", parents: [] },
    { sha: "p0", parents: ["next"] },
    { sha: "next", parents: [] },
  ]);
  expect(data.get("p599")!.column).toBe(599);
  expect(data.get("next")!.column).toBe(0);
  expect(Math.max(...Array.from(data.values(), (row) => row.incoming.length))).toBe(9);
});

import { canShowHistoryGraph, filters } from "../src/git/history";

test("date and first-parent limits preserve the history graph", () => {
  expect(canShowHistoryGraph({ text: "", options: { since: "2026-01-01" } })).toBe(true);
  expect(
    canShowHistoryGraph({ text: "", options: { until: "2026-01-31", firstParent: true } }),
  ).toBe(true);
  expect(
    canShowHistoryGraph({
      text: "",
      branches: ["refs/heads/main"],
      options: { regex: true, matchCase: true },
    }),
  ).toBe(true);
  for (const query of [
    { text: "fix" },
    { text: "", authors: ["Alice"] },
    { text: "", options: { path: "src" } },
    { text: "", options: { merges: "Merges" } },
    { text: "", options: { merges: "Non-merges" } },
    { text: "", file: { path: "src/file.ts", revision: "HEAD" } },
    { text: "fix", options: { since: "2026-01-01" } },
  ])
    expect(canShowHistoryGraph(query)).toBe(false);
});

test("history keeps paths literal and author names literal in regex searches", () => {
  const args = filters({
    text: "^fix",
    authors: ["A+B <a@example.com>"],
    options: { path: "-odd[1]", regex: true, firstParent: true, merges: "Merges", matchCase: true },
  });
  expect(args.includes("--author=A\\+B <a@example\\.com>")).toBe(true);
  expect(args.includes("--regexp-ignore-case")).toBe(false);
  expect(args.slice(-2).join()).toBe("--,-odd[1]");
  expect(args.includes("--first-parent") && args.includes("--merges")).toBe(true);
});

test("date filters reject invalid dates, reversed ranges and paths outside repository", () => {
  let failed = 0;
  for (const options of [
    { since: "2026-02-29" },
    { since: "2026-02-02", until: "2026-02-01" },
    { path: "../oops" },
  ]) {
    try {
      filters({ text: "", options });
    } catch {
      failed++;
    }
  }
  expect(failed).toBe(3);
});

import { Trail } from "../src/repository/trail";

test("navigation caps history, drops forward on a new visit and releases both stacks", () => {
  const trail = new Trail();
  const visit = (n: number) => ({ query: { text: String(n) }, sha: String(n), tab: "Commit" });
  for (let i = 0; i < 80; i++) trail.record(visit(i));
  for (let i = 80; i > 30; i--) expect(trail.move(visit(i), false)?.sha).toBe(String(i - 1));
  expect(trail.back()).toBe(false);
  expect(trail.move(visit(30), true)?.sha).toBe("31");
  trail.record(visit(31));
  expect(trail.forward()).toBe(false);
  trail.clear();
  expect(trail.back()).toBe(false);
});

test("an evicted merge page preserves incoming lanes across both sides of a fork", () => {
  const rows = [
    { sha: "m", parents: ["a", "b", "c"] },
    { sha: "a", parents: ["r"] },
    { sha: "c", parents: ["r"] },
    { sha: "b", parents: ["r"] },
    { sha: "r", parents: [] },
  ];
  const full = graph(rows);
  const seed = emptyBoundary();
  graph(rows.slice(0, 2), 0, undefined, seed);
  const tail = rows.slice(2);
  expect(graph(tail).get("c")!.column).toBe(0);
  expect(full.get("c")!.column).toBe(2);
  const restored = graph(tail, 9, seed);
  for (const row of tail)
    expect(JSON.stringify(restored.get(row.sha))).toBe(JSON.stringify(full.get(row.sha)));
});

import { rangeArgs } from "../src/git/range";
import { targets } from "../src/git/media";
test("comparison preserves direction for both trees and renamed binary files", () => {
  const a = { label: "a", sha: "a".repeat(40) },
    b = { label: "b", sha: "b".repeat(40) };
  expect(rangeArgs({ from: a, to: b }).join()).toBe("diff," + a.sha + "," + b.sha);
  expect(rangeArgs({ from: null, to: a }).join()).toBe("diff,-R," + a.sha);
  expect(rangeArgs({ from: a, to: null }).join()).toBe("diff," + a.sha);
  const f = {
    source: "commit" as const,
    status: "R",
    oldPath: "old",
    path: "new",
    range: { from: null, to: a },
  };
  const sides = targets(f, null);
  expect(sides.map((s) => s.label + ":" + s.path).join()).toBe("Working Tree:old,a:new");
  expect(targets({ ...f, status: "D" }, null).length).toBe(1);
  expect(targets({ ...f, status: "A" }, null)[0].ref).toBe(a.sha);
});

import { historyOffset, childCommits } from "../src/git/history";
import type { Git } from "../src/git/executor";
import { fromBase } from "../src/git/range";

test("filtered navigation handles split records and rejects a vanished commit", async () => {
  let args: string[] = [];
  const git = {
    run: async (a: string[], opts: { chunk: (v: string) => void }) => {
      args = a;
      opts.chunk("first\nsecond\nta");
      opts.chunk("rget\nlast\n");
      return "";
    },
  } as unknown as Git;
  const q = { text: "review", options: { path: "src", firstParent: true } };
  expect(await historyOffset(git, "target", 2, q)).toBe(2);
  expect(args.slice(2).join()).toBe(filters(q).join());
  let missing = "";
  try {
    await historyOffset(git, "gone", 2, q);
  } catch (e) {
    missing = String(e);
  }
  expect(missing.includes("Target moved")).toBe(true);
  await historyOffset(git, "first", 2, { ...q, file: { revision: "HEAD", path: "file name" } });
  expect(args.slice(-4).join()).toBe("--follow,HEAD,--,file name");
});

test("child traversal matches the full parent and accepts split output", async () => {
  const git = {
    run: async (_: string[], opts: { chunk: (v: string) => void }) => {
      opts.chunk("ab12 other\nab chi");
      opts.chunk("ld1 child2\n");
      return "";
    },
  } as unknown as Git;
  expect((await childCommits(git, "ab")).join()).toBe("child1,child2");
});

test("multiple best ancestors do not silently select an arbitrary merge base", async () => {
  const git = { run: async () => "a\nb\n" } as unknown as Git;
  const end = { label: "tip", sha: "a".repeat(40) };
  let failed = false;
  try {
    await fromBase(git, { from: end, to: end });
  } catch {
    failed = true;
  }
  expect(failed).toBe(true);
});

test("object arguments require one complete lowercase Git object ID", () => {
  for (const n of [40, 64]) {
    const id = "a".repeat(n);
    expect(fullObjectId(id)).toBe(true);
    for (const value of [id.slice(1), id + "^", id + "\n" + id, "--" + id])
      expect(fullObjectId(value)).toBe(false);
  }
});

import { readHistoryPage } from "../src/repository/historyPage";
test("refresh checks the visible page first and only falls back to page one for vanished commits", async () => {
  const offsets: number[] = [];
  let moved = false,
    missing = false,
    failed = false;
  const git = {
    run: async (args: string[], opts?: { chunk: (s: string) => void }) => {
      if (args[0] === "rev-list") {
        if (failed) throw Error("read failed");
        opts!.chunk(missing ? "a\nb\n" : "a\nb\nc\nd\nwanted\n");
        return "";
      }
      const offset = Number(args.find((a) => a.startsWith("--skip="))!.slice(7));
      offsets.push(offset);
      const id = !missing && offset === (moved ? 4 : 2) ? "wanted" : "another";
      return [id, "", "Test", "test@example.invalid", "Test", "1", "2", "revision", ""].join("\0");
    },
  } as unknown as Git;
  const refresh = () =>
    readHistoryPage(git, { text: "" }, 2, 0, { visible: { sha: "wanted", position: 3 } });
  expect((await refresh()).offset).toBe(2);
  expect(offsets).toEqual([2]);
  moved = true;
  expect((await refresh()).offset).toBe(4);
  missing = true;
  expect((await refresh()).offset).toBe(0);
  failed = true;
  let message = "";
  try {
    await refresh();
  } catch (error) {
    message = String(error);
  }
  expect(message).toBe("Error: read failed");
  expect(offsets).toEqual([2, 2, 4, 2, 0, 2]);
});

test("exclusive history keeps both directions pinned to object IDs across filters", () => {
  const from = { sha: "a".repeat(40), label: "main" },
    to = { sha: "b".repeat(40), label: "topic" };
  for (const side of ["from", "to"] as const) {
    const args = filters({
      text: "fix",
      branches: ["refs/heads/other"],
      exclusive: { from, to, side },
    });
    expect(args.slice(-3).join()).toBe(
      [side === "to" ? to.sha : from.sha, "^" + (side === "to" ? from.sha : to.sha), "--"].join(),
    );
    expect(args.includes("--grep=fix")).toBe(true);
    expect(args.includes("--all")).toBe(false);
  }
});

test("first-parent graph retains merge shape without a phantom second lane across pages", () => {
  const seed = emptyBoundary();
  const start = graph([{ sha: "tip", parents: ["a", "b"] }], 9, undefined, seed, true);
  expect(start.get("tip")!.merge).toBe(true);
  expect(seed.ids.join()).toBe("a");
  const tail = graph(
    [
      { sha: "a", parents: [] },
      { sha: "other", parents: ["b"] },
    ],
    9,
    seed,
    undefined,
    true,
  );
  expect(tail.get("a")!.incomingIds.join()).toBe("a");
  expect(tail.get("other")!.outgoingIds.join()).toBe("b");
  expect(tail.get("other")!.incomingIds.length).toBe(0);
});

import { focusedEdge, graphWidth } from "../src/git/graph";
test("side branches use nearby space and preserve first-parent colors through eviction", () => {
  const rows = [
    { sha: "merge", parents: ["trunk", "one", "two", "three"] },
    { sha: "one", parents: ["trunk"] },
    { sha: "three", parents: ["next", "side"] },
    { sha: "next", parents: ["trunk"] },
    { sha: "side", parents: ["two"] },
  ];
  const full = graph(rows);
  const fork = full.get("three")!;
  expect(fork.outgoing).toEqual([3, 4]);
  expect(fork.tone).toBe(full.get("next")!.tone);
  expect(fork.tone === full.get("side")!.tone).toBe(false);
  const seed = emptyBoundary();
  graph(rows.slice(0, 3), 0, undefined, seed);
  expect(graph(rows.slice(3), 9, seed).get("side")).toEqual(full.get("side"));
  expect(graphWidth(full, 4)).toBe(52);
});
test("focus stops at a shared parent and ignores sibling edges", () => {
  const focus = { sha: "merge", index: 2, parents: new Set(["left", "right"]), hover: true };
  expect(focusedEdge(focus, 1, "merge", true)).toBe(true);
  expect(focusedEdge(focus, 2, "left", true)).toBe(true);
  expect(focusedEdge(focus, 3, "right", false)).toBe(true);
  expect(focusedEdge(focus, 3, "right", true)).toBe(false);
  expect(focusedEdge(focus, 1, "left", false)).toBe(false);
});

test("a side branch reaching the ancestor first joins the primary lane across pages", () => {
  const seed = emptyBoundary();
  graph(
    [
      { sha: "tip", parents: ["main", "topic"] },
      { sha: "topic", parents: ["root"] },
    ],
    0,
    undefined,
    seed,
  );
  const rows = graph(
    [
      { sha: "main", parents: ["root"] },
      { sha: "root", parents: ["older"] },
    ],
    9,
    seed,
  );
  const main = rows.get("main")!;
  expect(main.join?.column).toBe(1);
  expect(main.outgoing).toEqual([0]);
  expect(rows.get("root")!.incoming).toEqual([0]);
  expect(rows.get("root")!.tone).toBe(main.tone);
});

import { linearRuns } from "../src/git/graph";
test("folds only straight interior runs, retaining refs, merges, and fork points", () => {
  const rows = Array.from({ length: 42 }, (_, i) => ({ sha: String(i), parents: [String(i + 1)] }));
  rows[7].parents.push("22");
  const runs = linearRuns(rows, graph(rows), new Set(["14", "30"]));
  const hidden = new Set(runs.flat());
  for (const sha of ["0", "7", "14", "22", "30", "41"]) expect(hidden.has(sha)).toBe(false);
  expect(hidden.has("36")).toBe(true);
  expect(runs.every((run) => run.length >= 5 && run.length <= 12)).toBe(true);
  expect(linearRuns(rows, new Map(), new Set())).toEqual([]);
});

test("eviction only advances graph lanes and preserves first-parent and octopus topology", () => {
  const rows = [
    { sha: "a", parents: ["b", "c", "d"] },
    { sha: "c", parents: ["e"] },
    { sha: "b", parents: ["e"] },
    { sha: "d", parents: ["e", "f"] },
    { sha: "e", parents: ["f"] },
  ];
  for (const firstParent of [true, false]) {
    let seed = emptyBoundary();
    for (const row of rows) {
      const full = emptyBoundary(),
        next = emptyBoundary();
      graph([row], 9, seed, full, firstParent);
      expect(graph([row], 0, seed, next, firstParent).size).toBe(0);
      expect(next).toEqual(full);
      seed = next;
    }
  }
});
