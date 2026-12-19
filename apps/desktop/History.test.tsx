import { test, expect } from "nsh/test";
import { graph } from "./src/git/graph";
import { shortSha } from "./src/git/parse";

test("merge lanes converge on the same ancestor", () => {
  const map = graph([{sha:"m",parents:["a","b"]},{sha:"a",parents:["r"]},
    {sha:"b",parents:["r"]},{sha:"r",parents:[]}]);
  expect(map.get("m")!.outgoing.join()).toBe("0,1");
  expect(map.get("b")!.outgoing.join()).toBe("0");
  expect(map.get("r")!.incoming.join()).toBe("0");
  expect(shortSha("123456789abc")).toBe("12345678");
});

import { treeEntries } from "./src/git/snapshot";
import { commits } from "./src/git/parse";

test("tree paths preserve whitespace and full object IDs", () => {
  const sha = "a".repeat(64);
  const c = commits([sha,"","A","a@example.invalid","A","1","2","title"].join("\0"))[0];
  const files = treeEntries("100644 blob "+sha+"\tsrc/文\t件\n.txt\0"+"160000 commit "+sha+"\tchild\0",c);
  expect(files[0].path).toBe("src/文\t件\n.txt");
  expect(files[0].object).toBe(sha);
  expect(shortSha(c.sha)).toBe("aaaaaaaa");
  expect(files[1].submodule).toBe(true);
});
