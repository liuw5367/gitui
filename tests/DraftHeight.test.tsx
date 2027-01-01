import { expect, open, test } from "nsh/test";

test("draft height stays fixed regardless of old saved heights", async () => {
  for (const saved of [undefined, "52", "80", "132"]) {
    const app = await open("./DraftHeightPreview.tsx", {
      platform: "macos",
      width: 600,
      height: 400,
      storage: saved === undefined ? {} : { "layout.commitMessage": saved },
    });
    await app.waitUntil(() => app.layout("id:commit-message")?.height === 74);
    expect(app.layout("id:commit-message")?.height).toBe(74);
    expect(app.count("Resize commit message")).toBe(0);
  }
});
