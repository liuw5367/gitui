import { cleanup, signal } from "nsh";
import { commitState } from "../git/commitScope";
import { changeFiles, discardSnapshot } from "../git/write";
import { DiscardDialog } from "../ui/DiscardDialog";
import type { Workbench } from "./workbench";

export function ConfirmDiscard(p: { w: Workbench }) {
  return (
    <If when={p.w.discard().length}>
      <Confirmation w={p.w} />
    </If>
  );
}

function Confirmation(p: { w: Workbench }) {
  const w = p.w,
    files = w.discard(),
    operation = w.discardAction();
  const trash = operation === "Move to Trash";
  const key = "Discard preview";
  const snapshot = signal<Awaited<ReturnType<typeof discardSnapshot>> | undefined>(undefined);
  if (!trash) {
    void w.read(key, (git) => discardSnapshot(git, files), snapshot.set);
    cleanup(() => {
      w.cancel(key);
      w.clearError(key);
    });
  }
  return (
    <DiscardDialog
      files={files}
      staging={w.lists().staging}
      trash={trash}
      close={() => w.discard.set([])}
      checking={!trash && !snapshot() && !w.errors()[key]}
      error={w.errors()[key]}
      disabled={
        (!trash && !snapshot()) || !!w.writing() || !!w.pending() || w.busy().includes("Changes")
      }
      confirm={() => {
        const expected = snapshot();
        w.discard.set([]);
        void w.write(operation, async (git) => {
          // 仅保留可完整重放的工作区补丁。暂存与混合来源不能简单反向写回磁盘。
          const patch = expected?.disk;
          const state =
            patch &&
            patch.length <= 2097152 &&
            !patch.includes("Binary files ") &&
            !patch.includes("\uFFFD") &&
            files.every((f) => f.source === "work" && !f.submodule && ["M", "D"].includes(f.status))
              ? await commitState(git)
              : null;
          await changeFiles(git, files, operation, undefined, expected);
          if (state && patch)
            w.rememberUndo(
              state,
              files.map((f) => f.path),
              async (g) => {
                const now = await discardSnapshot(g, files);
                if (now.disk || now.index !== expected?.index)
                  throw Error("File changed on disk. Reload before saving.");
                const args = ["apply", "--unidiff-zero", "--whitespace=nowarn"];
                await g.run([...args, "--check"], { input: patch });
                await g.run(args, { input: patch });
              },
            );
        });
      }}
    />
  );
}
