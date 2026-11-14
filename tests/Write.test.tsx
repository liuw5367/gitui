import { test, expect } from "nsh/test";
import { status } from "../src/git/parse";
import { selection } from "../src/git/write";

test("partial paths never silently include the other side", () => {
  const all = status("MM a\0 M b\0");
  expect(selection(all, [all[0]]).index).toBe(true);
  expect(selection(all, [all[2]]).names.join()).toBe("b");
  let blocked = false;
  try {
    selection(all, [all[1]]);
  } catch {
    blocked = true;
  }
  expect(blocked).toBe(true);
  expect(selection(all, all).names.join()).toBe("a,b");
});
