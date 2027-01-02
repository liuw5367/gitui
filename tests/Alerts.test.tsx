import { expect, open, test } from "nsh/test";

test("Gallery alerts and status badges show warning and error in both appearances", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./GalleryPreview.tsx", {
      platform: "macos",
      width: 850,
      height: 620,
      colorScheme,
    });
    await app.press("Alerts & badges");
    await app.waitFor("History will change");
    expect(app.texts()).toContain("Unavailable");
    await app.press("Error");
    await app.waitFor("Branch unavailable");
    await app.press("Warning");
    await app.waitFor("History will change");
  }
});
