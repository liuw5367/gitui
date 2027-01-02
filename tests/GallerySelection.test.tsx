import { expect, open, test } from "nsh/test";

test("Gallery finds selection and menu examples and filters branches", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.type("Search components", "MenuButton");
  await app.waitFor("Select & menus");
  await app.press("Select & menus");
  expect(app.enabled("Disabled example branches")).toBe(false);
  expect(app.enabled("Disabled example menu")).toBe(false);
  await app.press("Example branch");
  await app.type("Search example branches", "work");
  await app.waitFor("feature/long-branch-name");
  await app.press("feature/long-branch-name");
  await app.waitFor("Selected branch · feature");
});

test("Gallery menu changes checked commands and the selected order", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.type("Search components", "MenuButton");
  await app.press("Select & menus");
  await app.press("Example commands");
  expect(app.menu()?.find((item) => item.label === "Show details")?.checked).toBe(true);
  expect(app.menu()?.find((item) => item.label === "Unavailable command")?.disabled).toBe(true);
  await app.chooseMenuItem("Show details");
  await app.waitFor("Details · Off · Order · recent");
  await app.press("Example commands");
  expect(app.menu()?.find((item) => item.label === "Show details")?.checked).toBe(false);
  await app.chooseMenuItem("By name");
  await app.waitFor("Details · Off · Order · name");
  await app.press("Example commands");
  expect(app.menu()?.find((item) => item.label === "By name")?.checked).toBe(true);
  expect(app.menu()?.find((item) => item.label === "Most recent")?.checked).toBe(false);
  await app.keyboard.press("escape");
});
