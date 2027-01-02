import { expect, open, test } from "nsh/test";

test("a saving draft cannot be dismissed and a failed save retains the draft", async () => {
  const app = await open("./DraftPromptPreview.tsx", { platform: "macos" });
  await app.press("Save all");
  await app.keyboard.press("escape");
  await app.waitFor("Unsaved drafts");
  await app.waitFor("Error: Fixture save failed");
  expect(app.count("Proceeded")).toBe(0);
  await app.press("Cancel");
  await app.waitFor("Cancelled with draft");
});
