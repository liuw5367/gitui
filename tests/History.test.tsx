import { test, expect } from "nsh/test";
import { graph } from "../src/git/graph";
import { shortSha } from "../src/git/parse";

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
