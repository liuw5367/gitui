import { cleanup, signal } from "nsh";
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
          await changeFiles(git, files, operation, undefined, expected);
        });
      }}
    />
  );
}
