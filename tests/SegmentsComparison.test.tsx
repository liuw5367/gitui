import { expect, open, test } from "nsh/test";

test("neutral segments keep independent selections", async () => {
  const app = await open("./SegmentsComparisonPreview.tsx", {
    platform: "macos",
    width: 1000,
    height: 640,
  });
  await app.waitFor("Density · 3 options");
  await app.waitFor("Density: Default · Diff: Unified");
  await app.press("Compact");
  await app.waitFor("Density: Compact · Diff: Unified");
  await app.press("Split");
  await app.waitFor("Density: Compact · Diff: Split");
  expect(app.enabled("Unified")).toBe(true);
});
