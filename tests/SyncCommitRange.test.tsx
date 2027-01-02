import { expect, open, test } from "nsh/test";

test("sync ranges distinguish shared, divergent and untracked commits", async () => {
  const app = await open("./SyncCommitRangePreview.tsx", { platform: "macos" });
  await app.waitFor("Shared commit");
  await app.waitFor("Shared tip");
  await app.waitFor("Local only · 0");
  await app.waitFor("Remote only · 0");
  await app.press("Diverged");
  await app.waitFor("Local only · 2");
  await app.waitFor("Remote commits to replace · 1");
  expect(app.count("Shared commit")).toBe(0);
  await app.waitFor("Remote tip");
  await app.press("Untracked");
  await app.waitFor("Latest local commit");
  expect(app.count("Remote only · 0")).toBe(0);
});
