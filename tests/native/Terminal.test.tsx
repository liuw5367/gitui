import { open, test, expect } from "nsh/test";

test("Bottom panels stack their headers above content and share a draggable divider", async () => {
  const app = await open("../TerminalWorkspacePreview.tsx", {
    platform: "macos",
    width: 1160,
    height: 740,
  });
  await app.press("Git Console");
  await app.waitFor("id:git-console-content");
  const header = () => app.layout("id:bottom-panel-header")!;
  const divider = () => app.layout("id:bottom-panel-divider")!;
  const consoleContent = () => app.layout("id:git-console-content")!;
  expect(
    divider().height === 1 &&
      Math.abs(divider().y + divider().height - header().y) < 1 &&
      header().y + header().height <= consoleContent().y + 1,
  ).toBe(true);
  const before = consoleContent().height;
  await app.drag("id:bottom-panel-divider", { y: -60 });
  expect(Math.abs(consoleContent().height - before - 60) < 4).toBe(true);
  await app.press("Terminal");
  await app.waitFor("Terminal input");
  const terminal = app.layout("id:terminal-content")!;
  const viewport = app.layout("id:terminal-viewport")!;
  expect(
    header().y + header().height <= terminal.y + 1 &&
      terminal.height > 0 &&
      Math.abs(terminal.width - header().width) < 2,
  ).toBe(true);
  expect(
    Math.abs(viewport.x - terminal.x - 8) < 1 &&
      Math.abs(terminal.x + terminal.width - viewport.x - viewport.width) < 1 &&
      Math.abs(viewport.y - terminal.y - 6) < 1 &&
      Math.abs(terminal.y + terminal.height - viewport.y - viewport.height - 6) < 1,
  ).toBe(true);
  expect(Math.abs(header().height - 40) < 3).toBe(true);
  await app.drag("id:bottom-panel-divider", { y: 40 });
  await app.waitUntil(
    () => Math.abs(app.layout("id:terminal-content")!.height - terminal.height + 40) < 5,
  );
  await app.press("Close Terminal");
  await app.waitFor("End Terminal");
  await app.press("End Terminal");
});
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
