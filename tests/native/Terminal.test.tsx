import { open, test, expect } from "nsh/test";
test("Terminal keeps the same shell when hidden and can restart after exit", async () => {
  const app = await open("../TerminalPreview.tsx", { platform: "macos", width: 840, height: 440 });
  await app.waitFor("Terminal input");
  await app.wait(500);
  await app.keyboard.press("e");
  await app.keyboard.press("x");
  await app.press("Toggle panel");
  await app.press("Toggle panel");
  await app.wait(150);
  await app.keyboard.press("i");
  await app.keyboard.press("t");
  await app.keyboard.press("enter");
  await app.waitFor("Shell exited");
  await app.press("Restart");
  await app.press("Maximize Terminal");
  await app.waitFor("Restore Terminal");
  await app.press("Close Terminal");
  await app.press("Cancel");
  await app.press("Close Terminal");
  await app.press("End Terminal");
  expect(app.count("Terminal input")).toBe(0);
});

test("Workspace switches between Git Console and Terminal and protects the original repository", async () => {
  const app = await open("../TerminalWorkspacePreview.tsx", {
    platform: "macos",
    width: 1160,
    height: 740,
    colorScheme: "dark",
  });
  await app.press("Terminal");
  await app.waitFor("Terminal input");
  await app.wait(400);
  await app.press("Git Console");
  await app.waitFor("id:output-log");
  await app.press("Terminal");
  await app.waitFor("Maximize Terminal");
  await app.press("Switch repository");
  await app.press("Terminal");
  await app.waitFor("Switch Terminal");
  await app.press("Cancel");
  await app.press("Terminal");
  await app.press("Switch Terminal");
  await app.waitFor("Maximize Terminal");
  await app.press("Close Terminal");
  await app.press("End Terminal");
});
