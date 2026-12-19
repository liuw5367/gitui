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

import { ranges, selectedIds } from "./src/ui/diff/selection";

test("native ranges map both sides, skip context and check offsets after gaps",async()=>{
  const patch=parsePatch("diff --git a/a b/a\nindex 123..456 100644\n--- a/a\n+++ b/a\n@@ -4,3 +4,3 @@\n-a\n+b\n keep\n-c\n+d\n@@ -30 +30 @@\n-e\n+f\n");
  const view={lineInfo:async(side:"new"|"old",line:number)=>({file:0,side,line,number:[4,5,6,30][line]})};
  const changes=async(selection:ReturnType<typeof ranges>)=>{
    const ids=await selectedIds(view,patch,selection);
    return patch.blocks.flatMap(b=>b.lines).filter(l=>ids.has(l.id)).map(l=>l.raw);
  };
  expect(await changes(ranges({file:0,index:1,oldStart:2,newStart:2,oldLines:1,newLines:1}))).toEqual(["-c","+d"]);
  expect(await changes([{side:"new",start:0,end:3}])).toEqual(["+b","+d","+f"]);
  expect(await changes([{side:"old",start:3,end:3}])).toEqual(["-e"]);
  await expect(changes([{side:"old",start:1,end:1}])).rejects.toThrow();
  await expect(changes([{side:"new",start:3,end:4}])).rejects.toThrow();
});
