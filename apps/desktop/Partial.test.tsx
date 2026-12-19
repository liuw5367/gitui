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
