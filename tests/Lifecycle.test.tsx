import { expect, open, test } from "nsh/test";
import { beforeExit, drainStorage } from "../src/settings/storage";
import { exitController } from "../src/repository/exit";
import { Workbench } from "../src/repository/workbench";

test("main window close unloads the workspace", async () => {
  const app = await open("./DesktopPreview.tsx", { platform: "macos", storage: {} });
  await app.waitFor("Repository path");
  await app.window("main").pressClose();
  await app.wait(100);
  expect(app.windowIds()).toEqual([]);
  expect(app.quit()).toBe(true);
});

test("closing the main window keeps Gallery alive until the last close", async () => {
  const app = await open("./DesktopPreview.tsx", { platform: "macos", storage: {} });
  await app.waitFor("Repository path");
  await app.keyboard.press("mod+shift+d");
  await app.waitUntil(() => app.windowIds().includes("gallery"));
  await app.window("main").pressClose();
  await app.waitUntil(() => !app.windowIds().includes("main"));
  expect(app.quit()).toBe(false);
  await app.window("gallery").pressClose();
  expect(app.quit()).toBe(true);
});

test("quit request drains the main window", async () => {
  const app = await open("./DesktopPreview.tsx", { platform: "macos", storage: {} });
  await app.waitFor("Repository path");
  await app.quitRequest();
  await app.wait(100);
  expect(app.quit()).toBe(true);
});

test("a failed pending save stops exit and unregisters on cleanup", async () => {
  let calls = 0;
  const remove = beforeExit(async () => {
    calls++;
    throw Error("Save failed");
  });
  await expect(drainStorage()).rejects.toThrow("Save failed");
  remove();
  await drainStorage();
  expect(calls).toBe(1);
});

// reopen 仅无头驱动支持。关闭后再打开，验证旧窗口的选择状态没有常驻。
test("close and reopen the workspace ten times", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 1100, height: 720 });
  for (let i = 0; i < 10; i++) {
    await app.press("Restore workspace state on launch");
    await app.window("main").pressClose();
    if (app.window("main").state()?.visible) throw Error("main still visible");
    await app.reopen();
    if (!app.texts().includes("Unstaged")) throw Error("workspace not reset");
  }
});

test("the close shortcut uses the window exit path", async () => {
  const app = await open("./DesktopPreview.tsx", { platform: "macos", storage: {} });
  await app.waitFor("Repository path");
  await app.keyboard.press("mod+w");
  await app.wait(100);
  expect(app.quit()).toBe(true);
});

test("no-draft writes and duplicate close requests cannot skip the exit guard", async () => {
  const w = new Workbench({ root: "/tmp/guard", name: "guard", version: "" });
  const exit = exitController(
    () => w,
    () => {},
  );
  let closed = 0,
    cancelled = 0;
  const close = () => closed++,
    cancel = () => cancelled++;
  w.writing.set("Commit");
  exit.requestExit(close, cancel);
  expect(cancelled).toBe(1);
  expect(closed).toBe(0);
  w.writing.set("");
  w.mergeDrafts.set("f", { stages: "index", text: "conflict", picks: [], index: 0 });
  exit.requestExit(close, cancel);
  exit.requestExit(close, cancel);
  expect(cancelled).toBe(2);
  await exit.saveAllDrafts();
  expect(!!exit.guardError()).toBe(true);
  exit.cancelGuard();
  expect(cancelled).toBe(3);
  expect(w.mergeDrafts.size).toBe(1);
  expect(closed).toBe(0);
  exit.dispose();
  w.dispose();
});

test("discard confirmation does not erase drafts if settings cannot be saved", async () => {
  const w = new Workbench({ root: "/tmp/guard", name: "guard", version: "" });
  w.mergeDrafts.set("f", { stages: "index", text: "conflict", picks: [], index: 0 });
  const exit = exitController(
    () => w,
    () => {},
  );
  const remove = beforeExit(async () => {
    throw Error("disk full");
  });
  let closed = false;
  try {
    await new Promise<void>((resolve) => {
      exit.requestExit(() => {
        closed = true;
        resolve();
      }, resolve);
      exit.discardGuard();
    });
    expect(closed).toBe(false);
    expect(w.mergeDrafts.size).toBe(1);
  } finally {
    remove();
    exit.dispose();
    w.dispose();
  }
});
