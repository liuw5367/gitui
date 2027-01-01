import { expect, open, test } from "nsh/test";

test("segment comparisons share selections and keep disabled options", async () => {
  const app = await open("./SegmentsComparisonPreview.tsx", {
    platform: "macos",
    width: 1000,
    height: 640,
  });
  await app.waitFor("Official outline");
  expect(app.count("label:Files")).toBe(3);
  expect(app.enabled("label:Official outline workspace >> label:Branches")).toBe(false);
  await app.press("label:Official outline workspace >> label:Files");
  await app.waitFor("Workspace: Files · Density: Default · Diff: Unified");
  await app.press("label:Official outline diff >> label:Split");
  await app.waitFor("Workspace: Files · Density: Default · Diff: Split");
});
