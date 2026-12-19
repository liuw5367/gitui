import { expect, open, test } from "nsh/test";

test("native patch coordinates and complete text coordinates",async()=>{
  const app=await open("./GalleryPreview.tsx",{platform:"macos",width:980,height:640});
  await app.press("Diff Viewer");
  await app.press("Inspect");
  await app.wait(400);
  expect(app.texts().find(t=>t.startsWith("+"))).toBe('+3 −2 · 2 changes · L19 · title: "GitUI · 仓库",');
  await app.press("Texts");
  await app.press("Unified");
  await app.press("Inspect");
  await app.wait(400);
  expect(app.texts().find(t=>t.startsWith("+"))).toBe("+2 −2 · 2 changes · L2 · const item1 = 10;");
});

test("full text navigation and in-memory hunk actions",async()=>{
  const app=await open("./GalleryPreview.tsx",{platform:"macos",width:980,height:520});
  await app.press("Diff Viewer");
  await app.press("Texts");
  await app.press("Expand and navigate");
  await app.wait(400);
  expect(app.texts()).toContain("Scroll restored");
  await app.press("Collapse");
  await app.press("Revert first");
  await app.waitUntil(()=>app.texts().includes("Reverted in memory"));
  await app.press("Patch");
  await app.press("Texts");
  await app.press("Accept first");
  await app.waitUntil(()=>app.texts().includes("Accepted in memory"));
});

import { defaults, parsePreferences } from "./src/ui/diff/preferences";
test("invalid or stale preferences cannot change Git context",()=>{
  expect(parsePreferences("bad")).toEqual(defaults);
  expect(parsePreferences('{"mode":"split","context":99999,"ignore":"false"}')).toEqual(defaults);
  expect(parsePreferences('{"context":10,"mode":"Split"}').context).toBe(10);
});
