import { expect, open, test } from "nsh/test";

test("repository dialogs dismiss and preserve editable fields", async () => {
  const app = await open("./RepositoryDialogsPreview.tsx", {
    platform: "macos",
    width: 720,
    height: 520,
  });
  await app.press("Show tag");
  await app.waitFor("Lightweight tag");
  await app.press("Close");
  await app.press("Edit remote");
  await app.type("Remote URL", "https://example.com/changed");
  expect(app.value("Remote URL")).toBe("https://example.com/changed");
  await app.keyboard.press("escape");
  await app.waitFor("Edit remote");
  await app.press("Compare revisions");
  await app.waitFor("From revision");
  await app.press("Cancel");
  expect(app.count("From revision")).toBe(0);
});
