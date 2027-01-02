import { expect, open, test } from "nsh/test";

test("workspace tabs preserve selection, disabled options and count", async () => {
  const app = await open("./SegmentsPreview.tsx", { platform: "macos", width: 400, height: 160 });
  await app.waitFor("Selected: Changes");
  expect(app.texts()).toContain("3");
  expect(app.enabled("Branches")).toBe(false);
  await app.keyboard.press("tab");
  await app.keyboard.press("right");
  await app.waitFor("Selected: Files");
  await app.press("Changes");
  await app.waitFor("Selected: Changes");
  await app.press("Changes");
  await app.waitFor("Selected: Changes");
  await app.press("Enable branches");
  await app.press("Branches");
  await app.waitFor("Selected: Branches");
  const badge = app.layout("id:segment-count");
  expect(!!badge && !badge.clipped && !badge.hidden).toBe(true);
  await app.press("Files");
  await app.waitFor("Selected: Files");
});
