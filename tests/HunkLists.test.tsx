import { test, expect } from "nsh/test";
import { partition, segments, selectedLines, splitCounts } from "../src/repository/hunkLists";
const patch = (pos: number, first: string, second: string) =>
  "diff --git a/a b/a\nindex a..b 100644\n--- a/a\n+++ b/a\n@@ -" +
  pos +
  ",3 +" +
  pos +
  ",3 @@\n-old\n+" +
  first +
  "\n gap\n-old\n+" +
  second +
  "\n";
test("ownership follows unique edits across offsets without promoting stale selections", () => {
  const preview = patch(1, "one", "two");
  const entry = { path: "a", branch: "main", key: segments(preview)[1].key, list: "other" };
  const { split, kept } = partition(patch(40, "改", "two"), 3, "default", [entry]);
  expect(kept.length).toBe(1);
  expect(split.groups.get("other")?.length).toBe(2);
  expect(splitCounts(split).get("other")).toEqual({ added: 1, deleted: 1 });
  expect(splitCounts(split).get("default")).toEqual({ added: 1, deleted: 1 });
  expect(selectedLines(split, true).size).toBe(4);
  expect(
    selectedLines(split, true, { preview, context: 3, total: 4, ids: new Set([6]) }).size,
  ).toBe(0);
  expect(partition(patch(1, "two", "two"), 3, "default", [entry]).kept.length).toBe(0);
  expect(partition(patch(1, "one", "three"), 3, "default", [entry]).kept.length).toBe(0);
});
