import { test, expect } from "nsh/test";
import { signal } from "nsh";
import { listNavigation } from "../src/ui/listNavigation";
import type { ListRef } from "nsh/types";

test("picker follows identity, clamps navigation and drops stale results", () => {
  const rows = signal(["a", "b", "c"]);
  const nav = listNavigation(
    rows,
    (x) => x,
    () => "b",
  );
  expect(nav.active()).toBe("b");
  nav.move("ArrowDown");
  nav.move("ArrowDown");
  expect(nav.active()).toBe("c");
  rows.set(["c", "a"]);
  nav.move("ArrowUp");
  expect(nav.active()).toBe("c");
  rows.set(["d"]);
  expect(nav.active()).toBe("d");
  rows.set([]);
  nav.move("ArrowUp");
  expect(nav.active()).toBe(undefined);
  rows.set(["a", "b"]);
  nav.reset();
  expect(nav.active()).toBe("b");
});

test("picker scrolling uses the current visible range after resets and empty lists", () => {
  const calls: unknown[] = [];
  const nav = listNavigation(
    () => ["a", "b", "c", "d"],
    (x) => x,
    () => "a",
  );
  nav.bind({
    scrollToIndex: (options: unknown) => calls.push(options),
    scrollToOffset: (options: unknown) => calls.push(options),
  } as unknown as ListRef);
  nav.visible([{ index: 3 }, { index: 0 }, { index: 2 }]);
  nav.move("ArrowDown");
  expect(calls.length).toBe(0);
  nav.visible([]);
  nav.move("ArrowDown");
  expect(calls.length).toBe(1);
  nav.visible([{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }]);
  nav.reset();
  nav.move("ArrowDown");
  expect(calls.length).toBe(3);
});

import { workspaceState } from "../src/repository/workspaceState";

test("workspace starts in Changes and restores bounded file preferences", () => {
  expect(workspaceState("{").tab).toBe("Changes");
  expect(workspaceState("null").file).toBe("");
  expect(workspaceState('{"tab":"Commit","closed":[null,"Tags"]}').closed).toEqual(["Tags"]);
  expect(workspaceState('{"tab":"Commit"}').tab).toBe("Changes");
  const state = workspaceState(
    JSON.stringify({
      tab: "Files",
      expanded: Array(300).fill("folder"),
      file: "work:a",
    }),
  );
  expect(state.tab).toBe("Changes");
  expect(state.expanded.length).toBe(200);
});

import { recentFirst } from "../src/repository/QuickFile";
test("recent paths rank current files only and preserve remaining order", () => {
  const files = ["a", "b", "c", "d"].map((path) => ({ path, status: "", source: "work" as const }));
  const state = workspaceState(JSON.stringify({ recent: ["d", "missing", "b", null] }));
  expect(recentFirst(files, state.recent).map((f) => f.path)).toEqual(["d", "b", "a", "c"]);
  expect(recentFirst(files, [])).toBe(files);
});
