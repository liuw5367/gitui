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

import { checkState, checkTree } from "../src/git/commitScope";

test("commit guards compare the branch, HEAD, index contents and reviewed tree", () => {
  const state = { head: "abc", branch: "refs/heads/main", staged: "abc M file" };
  checkState(state, { ...state });
  checkTree("one", "one");
  let rejected = 0;
  for (const change of [
    { head: "def" },
    { branch: "refs/heads/other" },
    { staged: "def M file" },
  ]) {
    try {
      checkState(state, { ...state, ...change });
    } catch {
      rejected++;
    }
  }
  try {
    checkTree("one", "two");
  } catch {
    rejected++;
  }
  expect(rejected).toBe(4);
});
