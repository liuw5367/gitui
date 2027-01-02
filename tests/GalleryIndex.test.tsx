import { expect, open, test } from "nsh/test";

test("Gallery finds component families by their library names", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 640 });
  for (const [query, page] of [
    ["ToggleGroup", "Segments comparison"],
    ["Toast", "Feedback"],
    ["Dialog", "Dialogs"],
    ["Checkbox", "NSH UI"],
  ]) {
    await app.clear("Search components");
    await app.type("Search components", query);
    await app.waitFor(page);
    expect(app.shows(page)).toBe(true);
  }
});
