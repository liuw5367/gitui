import { branchAction, resetModes, type Request } from "../git/branches";
import type { Ref } from "../git/refs";
import { deleteUpstream, pushTag, syncRef } from "../git/sync";
import type { Workbench } from "./workbench";

export interface BranchRunOptions {
  name?: string;
  mainline?: number;
  switchAfterCreate?: boolean;
  tagMessage?: string;
  confirmDelete?: boolean;
  forceDelete?: boolean;
  removeRemote?: boolean;
  upstream?: Ref;
  autoStash?: boolean;
  destination?: { remote: string; ref: string };
  pushRemote?: string;
  preserveChecks?: boolean;
}

// 分支确认窗和直接执行共用同一条写入流程，确保锁、提示和导航行为一致。
export function runBranch(w: Workbench, req: Request, options: BranchRunOptions = {}) {
  const name = (options.name ?? "").trim();
  const reset = resetModes.some((mode) => mode.action === req.action);
  const network = req.action === "Push ref" || req.action === "Delete remote branch";
  const remoteBranch = options.confirmDelete && options.removeRemote ? options.upstream : undefined;
  w.dialog.set(null);
  void w.write(
    options.pushRemote ? "Create & Push" : req.action,
    async (git) => {
      if (network && options.destination) {
        w.pushing.set(git);
        try {
          await syncRef(git, req, options.destination);
        } catch (err) {
          if (String(err).includes("Cancelled"))
            throw Error("Operation stopped. Verify remote status.");
          throw err;
        }
        if (req.action === "Push ref") w.focusAfterWrite(req.target.sha);
        return;
      }
      if (remoteBranch)
        await deleteUpstream(git, { ...req, confirmDelete: !!options.confirmDelete }, remoteBranch);
      try {
        await branchAction(
          git,
          {
            ...req,
            confirmDelete: !!options.confirmDelete,
            forceDelete: !!options.forceDelete,
            mainline: options.mainline ?? 0,
            switchAfterCreate: options.switchAfterCreate ?? false,
            tagMessage: (options.tagMessage ?? "").trim(),
          },
          name,
          options.autoStash ?? false,
        );
      } catch (err) {
        if (remoteBranch)
          throw Error("Remote branch deleted. Local deletion failed: " + String(err));
        throw err;
      }
      if (options.pushRemote) {
        w.pushing.set(git);
        try {
          await pushTag(git, name, options.pushRemote);
        } catch (err) {
          throw Error(
            "Tag created locally. Push did not complete; verify remote status. " + String(err),
          );
        }
      }
      if (reset || ["Merge", "Rebase", "Cherry-pick", "Revert"].includes(req.action))
        w.focusAfterWrite();
      else if (options.pushRemote) w.focusAfterWrite(req.target.sha);
      else if (
        !["Tag", "Delete tag"].includes(req.action) &&
        (req.action !== "Create" || options.switchAfterCreate)
      )
        w.resetNavigation();
    },
    options.preserveChecks ?? (network || req.action === "Delete tag"),
  );
}
