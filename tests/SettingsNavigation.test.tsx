import { expect, open, test } from "nsh/test";

test("settings navigation switches pages with the keyboard and respects disabled state", async () => {
  const app = await open("./SettingsNavigationPreview.tsx", {
    platform: "macos",
    width: 500,
    height: 500,
  });
  await app.waitFor("Page: General");
  await app.keyboard.press("tab");
  await app.keyboard.press("down");
  await app.waitFor("Page: Appearance");
  await app.keyboard.press("down");
  await app.waitFor("Page: Shortcuts");
  await app.keyboard.press("down");
  await app.waitFor("Page: Updates");
  await app.keyboard.press("down");
  await app.waitFor("Page: Editor");
  await app.keyboard.press("up");
  await app.waitFor("Page: Updates");
  await app.press("Tools");
  await app.waitFor("Page: Tools");
  const repositories = app.layout("Repositories")!;
  const tools = app.layout("Tools")!;
  expect(tools.y - repositories.y <= 40).toBe(true);
  await app.press("Toggle navigation");
  expect(app.enabled("General")).toBe(false);
  await app.press("Toggle navigation");
  await app.press("General");
  await app.waitFor("Page: General");
});
