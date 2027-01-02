import { expect, open, test } from "nsh/test";

test("Gallery finds form controls by type and validates the example", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    width: 850,
    height: 740,
  });
  await app.type("Search components", "InputGroup");
  await app.waitFor("Inputs & fields");
  await app.press("Inputs & fields");
  await app.waitFor("Enter a Git remote URL.");
  await app.clear("Example remote name");
  await app.press("Validate");
  await app.waitFor("Enter a name without spaces.");
  await app.press("Reset example");
  expect(app.value("Example remote name")).toBe("origin");
});
