import { expect, open, test } from "nsh/test";

test("Gallery finds component families by their library names", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 640 });
  await app.waitFor("Components");
  await app.waitFor("Features");
  expect(app.shows("NSH UI")).toBe(false);
  for (const [query, page] of [
    ["ToggleGroup", "Segments"],
    ["Toast", "Feedback"],
    ["Dialog", "Dialogs"],
    ["Checkbox", "Controls"],
    ["FilterChip", "History Filters"],
    ["DescriptionList", "Git details"],
    ["Switch", "Control states"],
  ]) {
    await app.clear("Search components");
    await app.type("Search components", query);
    await app.waitFor(page);
    expect(app.shows(page)).toBe(true);
  }
});
