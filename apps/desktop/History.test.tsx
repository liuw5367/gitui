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
