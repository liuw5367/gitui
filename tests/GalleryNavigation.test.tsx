import { expect, open, test } from "nsh/test";

test("Gallery exposes navigation by component type without binding application shortcuts", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.type("Search components", "Tabs");
  await app.press("Navigation & tabs");
  await app.press("id:gallery-search-modes >> Files");
  await app.waitFor("Mode · Files");
  await app.press("Disable navigation");
  expect(app.enabled("General")).toBe(false);
  await app.press("Enable navigation");
  await app.press("Appearance");
  await app.waitFor("Page · Appearance");
});

test("Gallery finds the file tree by its list behavior", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.type("Search components", "Virtual List");
  await app.waitFor("File Tree");
  await app.press("File Tree");
  expect(app.shows("File Tree")).toBe(true);
});

test("Gallery preserves workspace and toolbar selections through narrow layouts", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 760, height: 520 });
  await app.press("Navigation & tabs");
  await app.press("id:gallery-workspace-navigation >> Branches");
  await app.press("Split");
  await app.waitFor("Document · Split");
  await app.press("Narrow sidebar");
  await app.waitFor("Sidebar width · 264");
  expect(app.count("Split")).toBe(0);
  await app.press("Use icon sidebar");
  await app.waitFor("Sidebar width · 200");
  await app.press("id:gallery-workspace-navigation >> Files");
  await app.waitFor("Workspace · Files");
  await app.press("Widen sidebar");
  await app.waitFor("Sidebar width · 360");
  await app.waitFor("Document · Split");
  expect(app.enabled("Split")).toBe(true);
});
