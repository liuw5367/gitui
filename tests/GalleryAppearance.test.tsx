import { expect, open, test } from "nsh/test";

test("Gallery switches between light and dark appearances", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    width: 850,
    height: 640,
    colorScheme: "light",
  });
  await app.waitFor("Switch to dark");
  await app.press("Switch to dark");
  await app.waitFor("Appearance · dark");
  await app.press("Switch to light");
  await app.waitFor("Appearance · light");
  expect(app.shows("Switch to dark")).toBe(true);
});
