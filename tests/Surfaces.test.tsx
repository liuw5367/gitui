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
