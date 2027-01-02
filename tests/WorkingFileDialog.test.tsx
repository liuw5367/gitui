import { expect, open, test } from "nsh/test";

test("file dialog shows name validation after asynchronous inspection", async () => {
  const app = await open("./WorkingFileDialogPreview.tsx", {
    platform: "macos",
    width: 720,
    height: 520,
  });
  await app.press("Rename fixture");
  await app.type("File name", "bad/name");
  await app.press("Apply");
  await app.waitFor("Error: Invalid file name");
  await app.press("Cancel");
  await app.press("Trash unreadable fixture");
  await app.waitFor("Error: Fixture read failed");
  expect(app.count("File name")).toBe(0);
  await app.press("Move to Trash");
  expect(app.count("Error: Fixture read failed") > 0).toBe(true);
});

test("escape closes a file form without applying its edited name", async () => {
  const app = await open("./WorkingFileDialogPreview.tsx", { platform: "macos" });
  await app.press("Rename fixture");
  await app.type("File name", "changed.txt");
  await app.keyboard.press("escape");
  expect(app.count("File name")).toBe(0);
  await app.press("Rename fixture");
  expect(app.value("File name")).toBe("file.txt");
});

test("a file form still focuses its input when opened", async () => {
  const app = await open("./WorkingFileDialogPreview.tsx", { platform: "macos" });
  await app.press("Rename fixture");
  await app.keyboard.press("x");
  await app.waitUntil(() => app.value("File name") === "x");
});

test("editing clears only the previous name error", async () => {
  const app = await open("./WorkingFileDialogPreview.tsx", { platform: "macos" });
  await app.press("Rename fixture");
  await app.type("File name", "bad/name");
  await app.press("Apply");
  await app.waitFor("Error: Invalid file name");
  await app.type("File name", "valid.txt");
  await app.waitUntil(() => app.count("Error: Invalid file name") === 0);
  await app.press("Cancel");
  await app.press("Rename unreadable fixture");
  await app.waitFor("Error: Fixture read failed");
  await app.type("File name", "other.txt");
  expect(app.count("Error: Fixture read failed") > 0).toBe(true);
});
