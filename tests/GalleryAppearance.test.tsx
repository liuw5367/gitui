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

test("Gallery appearance preview updates native tokens and restores on leaving", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./GalleryPreview.tsx", {
      platform: "macos",
      width: 760,
      height: 520,
      colorScheme,
    });
    await app.press("Control density");
    await app.waitFor("Application appearance preview");
    const metric = () =>
      app.texts().find((value) => value.startsWith("Control ") && value.includes("card gap"));
    const baseline = metric();
    expect(!!baseline).toBe(true);
    await app.press("Compact");
    await app.waitUntil(() => metric() !== baseline);
    const compact = metric();
    await app.press("Larger preview text");
    await app.waitUntil(() => metric() !== compact);
    await app.press("Preview system accent");
    await app.press("Restore appearance");
    await app.waitUntil(() => metric() === baseline);
    await app.press("Relaxed");
    await app.waitUntil(() => metric() !== baseline);
    await app.press("Colors");
    await app.press("Control density");
    await app.waitUntil(() => metric() === baseline);
  }
});
