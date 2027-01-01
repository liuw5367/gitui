import { expect, open, test } from "nsh/test";

test("select displays a value outside the available options", async () => {
  const app = await open("./SelectPreview.tsx", { platform: "macos", width: 500, height: 200 });
  expect(app.texts()).toContain("feature/new");
});
