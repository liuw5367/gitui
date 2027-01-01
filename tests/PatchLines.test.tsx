import { expect, open, test } from "nsh/test";

test("long patch lines stay in their text column and selection survives wrapping", async () => {
  const app = await open("./PatchLinesPreview.tsx", { platform: "macos", width: 420, height: 360 });
  await app.waitFor("Line 6");
  const first = app.layout("id:patch-text:Line 6");
  const second = app.layout("id:patch-text:Line 7");
  expect((first?.height ?? 0) > 0).toBe(true);
  expect(first?.height === second?.height).toBe(true);
  expect(first?.x === second?.x).toBe(true);
  await app.press("Line 6");
  await app.waitFor("1 selected");
  await app.press("Toggle wrap");
  await app.waitUntil(
    () => (app.layout("id:patch-text:Line 6")?.height ?? 0) > (first?.height ?? 0),
  );
  expect(app.layout("id:patch-text:Line 6")?.x).toBe(first?.x);
  expect(app.layout("id:patch-gutter:Line 6")?.y).toBe(app.layout("id:patch-text:Line 6")?.y);
  await app.press("Block 1");
  await app.waitFor("2 selected");
  await app.press("Block 1");
  await app.waitFor("0 selected");
});
