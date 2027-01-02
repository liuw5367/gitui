import { expect, open, test } from "nsh/test";

test("Text search gives results and preview two and three parts of available height", async () => {
  const app = await open("./TextSearchPreview.tsx", { platform: "macos", width: 800, height: 560 });
  await app.waitFor("id:search-preview-editor");
  const results = app.layout("id:search-results")!.height;
  const preview = app.layout("id:search-preview")!.height;
  const divider = app.layout("id:search-divider")!;
  const previewTop = app.layout("id:search-preview")!.y;
  expect(Math.abs(divider.y + divider.height - previewTop) < 1).toBe(true);
  expect(results > 0 && Math.abs(results - (preview * 2) / 3) < 2).toBe(true);
  await app.drag("id:search-divider", { y: 60 });
  const larger = app.layout("id:search-results")!.height;
  expect(Math.abs(larger - results - 60) < 3).toBe(true);
  expect(Math.abs(app.layout("id:search-preview")!.height - preview + 60) < 3).toBe(true);
  await app.drag("id:search-divider", { y: -90 });
  expect(Math.abs(app.layout("id:search-results")!.height - results + 30) < 3).toBe(true);
  await app.waitFor("id:search-preview-editor");
});
