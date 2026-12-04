import { expect, open, test } from "nsh/test";

test("opens the Rust application content inside the TSX window", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("No repositories yet");
});
