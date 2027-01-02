import { expect, open, test } from "nsh/test";

test("Gallery commit preview supports hover and keyboard-accessible details", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    width: 850,
    height: 620,
  });
  await app.press("Hints & previews");
  await app.hover("Hover commit");
  await app.waitFor("Improve keyboard navigation in repository history");
  await app.hover("Toolbar hint");
  await app.waitUntil(() => app.count("Copy blame SHA") === 0);
  await app.press("Commit details");
  await app.waitFor("src/repository/Timeline.tsx");
  await app.press("Copy blame SHA");
  expect(app.clipboard()).toBe("a83f0d21a83f0d21a83f0d21a83f0d21a83f0d21");
  await app.keyboard.press("escape");
});
