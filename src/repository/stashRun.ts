import { changeStash } from "../git/stashHistory";
import type { Stash } from "../git/stash";
import type { Workbench } from "./workbench";

// 应用和弹出不改写提交历史，可直接执行；丢弃仍由确认窗确认。
export function runStash(w: Workbench, stash: Stash, action: "Apply" | "Pop" | "Drop") {
  if (w.writing() || w.pending() || w.busy().includes("Changes")) return;
  w.stashAction.set(null);
  void w.write(action + " stash", (git) => changeStash(git, stash, action));
}
