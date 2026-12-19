import { expect, open, test } from "nsh/test";

test("desktop entry", async () => {
  const app = await open("./App.tsx", {platform: "macos", width: 1160, height: 740});
  await app.press("Switch repository");
  await app.press("reader-web");
  expect(app.texts()).toContain("main");
});

test("Gallery opens independently", async () => {
  const app = await open("./App.tsx", {platform: "macos", width: 1100, height: 720});
  await app.keyboard.press("mod+shift+d");
  await app.wait(240);
  expect(app.window("gallery").state()?.visible).toBe(true);
  await app.window("gallery").pressClose();
});
