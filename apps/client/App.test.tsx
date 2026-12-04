import { expect, open, test } from "nsh/test";

test("renders the TSX Welcome page over the native application host", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("No repositories yet");
  expect(app.texts()).toContain("No repositories yet");
});
