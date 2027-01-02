import { expect, open, test } from "nsh/test";

test("settings takes over Gallery appearance and scheme previews", async () => {
  const app = await open("./GalleryOverlapPreview.tsx", {
    platform: "macos",
    width: 900,
    height: 680,
  });
  await app.press("Open test gallery");
  await app.press("Switch to dark");
  await app.press("Control density");
  await app.press("Compact");
  await app.press("Open test settings");
  await app.press("Appearance");
  expect(app.enabled("label:Preview density >> Compact")).toBe(false);
  await app.press("label:Density >> Relaxed");
  await app.press("General");
  await app.press("Dark");
  await app.window("gallery").pressClose();
  await app.press("Close");
  await app.waitFor("Runtime Relaxed · Saved Relaxed · dark · dark");
});

test("leaving Gallery after saving settings preserves the new appearance", async () => {
  const app = await open("./GalleryOverlapPreview.tsx", {
    platform: "macos",
    width: 900,
    height: 680,
  });
  await app.press("Open test gallery");
  await app.press("Switch to dark");
  await app.press("Control density");
  await app.press("Compact");
  await app.press("Open test settings");
  await app.press("Appearance");
  await app.press("label:Density >> Relaxed");
  await app.press("Close");
  await app.waitFor("Runtime Relaxed · Saved Relaxed · light · light");
  await app.press("Compact");
  await app.press("Colors");
  await app.waitFor("Runtime Relaxed · Saved Relaxed · light · light");
  await app.window("gallery").pressClose();
  await app.waitFor("Runtime Relaxed · Saved Relaxed · light · light");
});

test("Gallery does not restore over an appearance changed by another source", async () => {
  const app = await open("./GalleryOverlapPreview.tsx", {
    platform: "macos",
    width: 900,
    height: 680,
  });
  await app.press("Open test gallery");
  await app.press("Control density");
  await app.press("Compact");
  await app.press("Apply external appearance");
  await app.press("Colors");
  await app.waitFor("Runtime Relaxed · Saved Default · light · light");
  await app.window("gallery").pressClose();
  await app.waitFor("Runtime Relaxed · Saved Default · light · light");
});
