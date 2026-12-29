import { signal } from "nsh";
import type { Notify } from "../ui/Feedback";
import { diagnostic } from "../diagnostics";
import { t } from "../settings/i18n";
import { drainStorage } from "../settings/storage";
import { saveDraftFiles } from "./draftGuard";
import type { Workbench } from "./workbench";

type Exit = { proceed: () => void; cancel?: () => void };

// 切库和退出共享草稿确认。只有真正卸载会话才清空草稿，落盘失败仍能回到编辑器。
export function exitController(session: () => Workbench | null, notify: Notify) {
  const pendingExit = signal<Exit | null>(null);
  const guardError = signal("");
  const guardBusy = signal(false);
  const closing = signal(false);
  let alive = true;
  function blocked() {
    if (session()?.writing()) {
      notify("Wait for the current operation to finish.", "warning");
      return true;
    }
    return !alive || guardBusy() || closing() || !!pendingExit();
  }
  function guard(proceed: () => void, cancel?: () => void) {
    if (blocked()) return cancel?.();
    const w = session();
    if (!w || (!w.fileDrafts.size && !w.mergeDrafts.size)) return proceed();
    guardError.set("");
    pendingExit.set({ proceed, cancel });
  }
  function requestExit(proceed: () => void, cancel?: () => void) {
    guard(async () => {
      const w = session();
      const files = new Map(w?.fileDrafts);
      const merges = new Map(w?.mergeDrafts);
      closing.set(true);
      try {
        await drainStorage();
        await diagnostic("window.closing");
      } catch (error) {
        diagnostic("settings.failed", { error });
        if (alive) notify(String(error), "error");
        cancel?.();
        return;
      } finally {
        closing.set(false);
      }
      // 确认仅对当时的草稿生效，等待存储期间发生的新操作不能被此前的放弃覆盖。
      if (blocked() || w !== session()) return cancel?.();
      if (
        w &&
        ([...w.fileDrafts].some(([path, draft]) => files.get(path) !== draft) ||
          [...w.mergeDrafts].some(([path, draft]) => merges.get(path) !== draft))
      )
        return requestExit(proceed, cancel);
      proceed();
    }, cancel);
  }
  function cancelGuard() {
    if (guardBusy()) return;
    const request = pendingExit();
    pendingExit.set(null);
    request?.cancel?.();
  }
  function discardGuard() {
    if (guardBusy() || session()?.writing()) return;
    const request = pendingExit();
    pendingExit.set(null);
    request?.proceed();
  }
  async function saveAllDrafts() {
    const w = session(),
      request = pendingExit();
    if (!w || !request || guardBusy() || w.writing()) return;
    guardBusy.set(true);
    guardError.set("");
    try {
      await saveDraftFiles(w);
      // 合并结果需要用户回到冲突视图确认。
      if (w.fileDrafts.size || w.mergeDrafts.size)
        throw Error(t("Resolve merge drafts in the conflict view before leaving."));
    } catch (e) {
      guardError.set(String(e));
      return;
    } finally {
      guardBusy.set(false);
    }
    if (alive && request === pendingExit() && w === session()) discardGuard();
  }
  function dispose() {
    alive = false;
    pendingExit()?.cancel?.();
    pendingExit.set(null);
  }
  return {
    guard,
    requestExit,
    closing,
    pendingExit,
    guardError,
    guardBusy,
    cancelGuard,
    discardGuard,
    saveAllDrafts,
    dispose,
  };
}
