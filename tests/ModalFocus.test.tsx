import { expect, open, test } from "nsh/test";

test("enter cannot cancel an unavailable confirmation until cancel is focused", async () => {
  const app = await open("./ModalFocusPreview.tsx", { platform: "macos" });
  await app.keyboard.press("enter");
  await app.waitFor("Unavailable confirmation");
  expect(app.count("Cancelled")).toBe(0);
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor("Cancelled");
});
