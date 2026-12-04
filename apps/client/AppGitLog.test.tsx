import { expect, open, test } from "nsh/test";

test("renders the TSX operation log route inside the native workspace", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("Operation Log");
  expect(app.texts()).toContain("Operation Log");
  expect(app.texts()).toContain("0 changed");
});
