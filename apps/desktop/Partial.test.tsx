import { expect, test } from "nsh/test";
import { parsePatch, selectedPatch } from "./src/git/partial";

test("partially selected edits preserve the untouched source on each side",()=>{
  const patch=parsePatch("diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n@@ -1,3 +1,3 @@\n keep\n-old\n+new\n end\n");
  const rows=patch.blocks[0].lines;
  const add=selectedPatch(patch,new Set([rows[2].id]),false);
  expect(add.endsWith("@@ -1,3 +1,4 @@\n keep\n old\n+new\n end\n")).toBe(true);
  const undo=selectedPatch(patch,new Set([rows[1].id]),true);
  expect(undo.endsWith("@@ -1,4 +1,3 @@\n keep\n-old\n new\n end\n")).toBe(true);
});

test("empty sides use the preceding line number in either direction",()=>{
  const header="diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n";
  for (const body of ["@@ -0,0 +1,2 @@\n+a\n+b\n","@@ -1,2 +0,0 @@\n-a\n-b\n"]) {
    const patch=parsePatch(header+body);
    const ids=new Set(patch.blocks[0].lines.map(line=>line.id));
    for (const reverse of [true,false]) expect(selectedPatch(patch,ids,reverse)).toBe(header+body);
  }
});
