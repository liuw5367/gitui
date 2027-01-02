import { expect, open, test } from "nsh/test";

test("select displays a value outside the available options", async () => {
  const app = await open("./SelectPreview.tsx", { platform: "macos", width: 500, height: 200 });
  expect(app.texts()).toContain("feature/new");
});

test("searchable select filters keywords, shows empty results and accepts a choice", async () => {
  const app = await open("./SelectPreview.tsx", { platform: "macos", width: 500, height: 400 });
  await app.press("Search branches");
  await app.type("Find a branch", "missing");
  await app.waitFor("No matching branches");
  await app.clear("Find a branch");
  await app.type("Find a branch", "work");
  await app.waitFor("feature/long-branch-name");
  await app.press("feature/long-branch-name");
  await app.waitFor("Selected branch · feature");
});

test("select supports keyboard dismissal and choice, and respects disabled state", async () => {
  const app = await open("./SelectPreview.tsx", { platform: "macos", width: 500, height: 400 });
  expect(app.enabled("Disabled branches")).toBe(false);
  await app.press("Empty branches");
  await app.waitFor("No branches available");
  await app.keyboard.press("escape");
  await app.press("Search branches");
  expect(app.enabled("archive")).toBe(false);
  await app.type("Find a branch", "work");
  await app.keyboard.press("down");
  await app.keyboard.press("return");
  await app.waitFor("Selected branch · feature");
});
