import { expect, open, test } from "nsh/test";

test("Text search gives results and preview two and three parts of available height", async () => {
  const app = await open("./TextSearchPreview.tsx", { platform: "macos", width: 800, height: 560 });
  await app.waitFor("id:search-preview-editor");
  const results = app.layout("id:search-results")!.height;
  const preview = app.layout("id:search-preview")!.height;
  expect(results > 0 && Math.abs(results - (preview * 2) / 3) < 2).toBe(true);
});
