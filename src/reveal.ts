import { diagnostic } from "./diagnostics";
import { run } from "process";
import { absoluteFolder, macTools, windows } from "./platform";
import { windowsAction } from "./windows";
import { t } from "./settings/i18n";

export async function reveal(paths: string[]) {
  const start = Date.now();
  try {
    await dispatchReveal(paths);
    // 系统只确认收到定位请求，不保证窗口已置前。日志不记录文件名。
    diagnostic("reveal.dispatched", { ms: Date.now() - start });
  } catch (error) {
    diagnostic("reveal.failed", { ms: Date.now() - start, error });
    throw error;
  }
}

async function dispatchReveal(paths: string[]) {
  if (!paths.length || paths.some((path) => !absoluteFolder(path) || path.includes("\uFFFD")))
    throw Error(t("Could not open file"));
  if (windows) {
    if (paths.length !== 1) throw Error("Select one file");
    await windowsAction("reveal", paths[0]);
    return;
  }
  const result = await run(macTools.open, ["-R", ...paths], { timeoutMs: 10000 });
  if (result.code !== 0) throw Error(result.stderr || t("Could not open file"));
}

export async function openDirectory(path: string, terminal = false) {
  if (!absoluteFolder(path) || path.includes("\uFFFD")) throw Error(t("Could not open file"));
  if (windows) return windowsAction(terminal ? "terminal" : "repository", path);
  const result = await run(macTools.open, terminal ? ["-b", "com.apple.Terminal", path] : [path], {
    timeoutMs: 10000,
  });
  if (result.code !== 0) throw Error(result.stderr || t("Could not open file"));
}
