import { expect, open, test } from "nsh/test";

test("Gallery surfaces open and close in both appearances", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./GalleryPreview.tsx", {
      platform: "macos",
      width: 850,
      height: 640,
      colorScheme,
    });
    await app.press("Cards & overlays");
    await app.waitFor("Card");
    await app.press("Open popover");
    await app.waitFor("Popover");
    await app.keyboard.press("escape");
    await app.press("Open dialog");
    await app.waitFor("Dialog");
    await app.press("Close example");
    expect(app.count("Close example")).toBe(0);
  }
});

test("Gallery density samples keep their input and selection independent", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    width: 760,
    height: 520,
  });
  await app.press("Control density");
  await app.waitFor("Current appearance");
  await app.type("Compact input", "feature");
  expect(app.value("Compact input")).toBe("feature");
  expect(app.value("Default input")).toBe("");
  await app.press("Compact selection");
  await app.type("Relaxed input", "release");
  expect(app.value("Compact input")).toBe("feature");
  expect(app.value("Relaxed input")).toBe("release");
});

test("a nested popover closes before its parent dialog", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    width: 760,
    height: 520,
  });
  await app.press("Cards & overlays");
  await app.press("Open dialog");
  await app.press("Open nested popover");
  await app.waitFor("Nested popover");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("Nested popover") === 0);
  expect(app.count("Nested popover")).toBe(0);
  await app.waitFor("Close example");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("Close example") === 0);
  expect(app.count("Close example")).toBe(0);
});

test("reset paths requires confirmation and cancellation leaves the example unchanged", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos" });
  await app.press("Dialogs");
  await app.press("Reset paths");
  await app.waitFor("Reset tool paths?");
  await app.press("Cancel");
  expect(app.count("Example paths reset")).toBe(0);
  await app.press("Reset paths");
  await app.press("Reset");
  await app.waitFor("Example paths reset");
});

test("reset paths handles Escape and Enter without resetting on cancellation", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos" });
  await app.press("Dialogs");
  await app.press("Reset paths");
  await app.waitFor("Reset tool paths?");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("Reset tool paths?") === 0);
  expect(app.count("Example paths reset")).toBe(0);
  await app.press("Reset paths");
  await app.waitFor("Reset tool paths?");
  await app.keyboard.press("enter");
  await app.waitFor("Example paths reset");
});
