import { expect, open, test } from "nsh/test";

test("segments preserve selection, disabled options and count", async () => {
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
  const first = app.viewStyle("label:Changes");
  const middle = app.viewStyle("label:Branches");
  expect(!!first?.borderColors && !!middle?.borderColors).toBe(true);
  expect(first?.borderColors?.[1]).toBe(middle?.borderColors?.[1]);
  await app.press("Files");
  await app.waitFor("Selected: Files");
  const previous = app.viewStyle("label:Branches");
  const last = app.viewStyle("label:Files");
  expect(!!previous?.borderColors && !!last?.borderColors).toBe(true);
  expect(previous?.borderColors?.[1]).toBe(last?.borderColors?.[1]);
});
