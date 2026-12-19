import { open, test } from "nsh/test";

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
