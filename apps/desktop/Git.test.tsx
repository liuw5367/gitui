import { test, expect } from "nsh/test";
import { status, withStats, changedPaths, commits } from "./src/git/parse";

test("NUL status preserves both sides and special paths", () => {
  const rows = status("MM a\nb\0R  新\0旧\0?? -x\0UU c\0");
  expect(rows.map(r => r.source).join()).toBe("index,work,index,untracked,conflict");
  expect(rows[2].oldPath).toBe("旧");
  expect(rows[0].path).toBe("a\nb");
});

test("numstat, binary, rename and merge parents", () => {
  const rows = withStats(changedPaths("R100\0old\0a\tb\0M\0image\0"), "4\t2\t\0old\0a\tb\0-\t-\timage\0");
  expect(rows[0].deleted).toBe(2);
  expect(rows[1].binary).toBe(true);
  expect(commits(["hash","a b","name","email","user","1","2","title",""].join("\0"))[0].parents.length).toBe(2);
});

import { defaults, reconcile } from "./src/repository/changelists";
test("changelists preserve renames without duplicating staged paths", () => {
  const state = defaults();
  state.lists.push({id:"custom",title:"Work"});
  state.assignments = [["old","custom"]];
  const updated = reconcile(state,status("RM new\0old\0?? tmp\0"));
  expect(updated.assignments.length).toBe(1);
  expect(updated.assignments[0].join()).toBe("new,custom");
});

import { describePatch } from "./src/git/diff";

test("metadata distinguishes empty files, links, mode changes and patch content",()=>{
  expect(describePatch("new file mode 100644\n","A").message).toBe("Empty file · added");
  expect(describePatch("deleted file mode 100644\n","D").message).toBe("Empty file · deleted");
  expect(describePatch("old mode 100644\nnew mode 100755\n","M").message).toBe("Mode · 100644 → 100755");
  expect(describePatch("index abc..def 120000\n@@ -1 +1 @@\n-a\n+b\n","M").info).toBe("Symbolic link · target");
  expect(describePatch("index abc..def 160000\n@@ -1 +1 @@\n-a\n+b\n","M").info).toBe("Submodule · revision");
  expect(describePatch("diff --git a/b b/b\n@@ -1 +1 @@\n-a\n+old mode 100755\n","M").info).toBe(undefined);
});
