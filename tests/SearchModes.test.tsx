import { expect, open, test } from "nsh/test";

test("search tabs select the requested mode", async () => {
  const app = await open("./SearchModesPreview.tsx", {
    platform: "macos",
    width: 500,
    height: 200,
  });
  await app.waitFor("Current mode: Commands");
  await app.keyboard.press("tab");
  await app.keyboard.press("right");
  await app.waitFor("Current mode: Files");
  await app.keyboard.press("right");
  await app.waitFor("Current mode: Text");
  await app.press("Commands");
  await app.waitFor("Current mode: Commands");
  expect(app.count("Search mode")).toBe(1);
});
