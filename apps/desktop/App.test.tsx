import { expect, open, test } from "nsh/test";

test("desktop entry", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("GitUI");
});
