import { test, expect } from "nsh/test";
import { reviewQueue } from "../src/repository/fileReview";
import type { Change } from "../src/git/parse";
test("file review skips marked paths and wraps across groups", () => {
  const files: Change[] = ["a", "b", "b", "c"].map((path) => ({
    path,
    source: "work",
    status: "M",
  }));
  const marked = new Map([["b", "stamp"]]);
  expect(reviewQueue(files, marked, "a")?.path).toBe("c");
  expect(reviewQueue(files, marked, "c")?.path).toBe("a");
  marked.set("a", "stamp");
  expect(reviewQueue(files, marked, "c")).toBe(undefined);
});
