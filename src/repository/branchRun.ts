import { branchAction, BranchNeedsForce, resetModes, type Request } from "../git/branches";
import type { Ref } from "../git/refs";
import { deleteRemoteTag, verifyUpstream, pushTag, syncRef } from "../git/sync";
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
  deleteTagRemote?: string;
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
        w.transfer.set(git);
        try {
          await syncRef(git, req, options.destination);
        } catch (err) {
          if (git.cancelled) throw Error("Operation stopped. Verify remote status.");
          throw err;
        }
        if (req.action === "Push ref") w.focusAfterWrite(req.target.sha);
        if (req.action === "Delete remote branch" && req.target.kind === "Remotes")
          await w.afterBranchDelete(git, req.target);
        return;
      }
      const remoteDestination = remoteBranch
        ? await verifyUpstream(git, { ...req, confirmDelete: true }, remoteBranch)
        : undefined;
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
        if (err instanceof BranchNeedsForce) {
          w.dialog.set({
            ...req,
            forceDelete: true,
            removeRemote: !!options.removeRemote,
          });
        }
        throw err;
      }
      try {
        if (remoteBranch && remoteDestination) {
          try {
            await syncRef(
              git,
              { ...req, action: "Delete remote branch", target: remoteBranch },
              remoteDestination,
            );
          } catch (err) {
            throw Error(
              "Local branch deleted. Remote deletion did not complete; verify remote status. " +
                String(err),
            );
          }
          await w.afterBranchDelete(git, remoteBranch);
        }
      } finally {
        if (req.action === "Delete" && req.target.kind === "Local")
          await w.afterBranchDelete(git, req.target);
      }
      if (req.action === "Delete tag" && req.target.kind === "Tags" && options.deleteTagRemote) {
        w.transfer.set(git);
        try {
          await deleteRemoteTag(git, req.target, options.deleteTagRemote);
        } catch (err) {
          throw Error(
            "Local tag deleted. Remote deletion did not complete; verify remote status. " +
              String(err),
          );
        }
      }
      if (options.pushRemote) {
        w.transfer.set(git);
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
        !["Tag", "Delete tag", "Delete"].includes(req.action) &&
        (req.action !== "Create" || options.switchAfterCreate)
      )
        w.resetNavigation();
    },
    options.preserveChecks ?? (network || req.action === "Delete tag"),
  );
}
