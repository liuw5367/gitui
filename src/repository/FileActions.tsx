import { changeFiles } from "../git/write";
import { DiscardDialog } from "../ui/DiscardDialog";
import type { Workbench } from "./workbench";

export function ConfirmDiscard(p: { w: Workbench }) {
  const w = p.w;
  return (
    <If when={w.discard().length}>
      <DiscardDialog
        files={w.discard()}
        staging={w.lists().staging}
        trash={w.discardAction() === "Move to Trash"}
        close={() => w.discard.set([])}
        disabled={!!w.writing() || !!w.pending() || w.busy().includes("Changes")}
        confirm={() => {
          const files = w.discard(),
            operation = w.discardAction();
          w.discard.set([]);
          void w.write(operation, async (git) => {
            await changeFiles(git, files, operation);
          });
        }}
      />
    </If>
  );
}
