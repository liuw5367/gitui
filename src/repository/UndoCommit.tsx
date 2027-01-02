import { cleanup, signal, View } from "nsh";
import { previewUndo, undoCommit, type UndoTarget } from "../git/undoCommit";
import { shortSha } from "../git/parse";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { ModalHeading, ModalFooter, Modal } from "../ui/Dialog";
import type { Workbench } from "./workbench";

export function UndoCommit(p: { w: Workbench; target: UndoTarget }) {
  const w = p.w,
    target = p.target;
  const preview = signal<Awaited<ReturnType<typeof previewUndo>> | null>(null);
  const error = signal("");
  const key = "Undo Last Commit";
  const close = () => w.undoTarget.set(null);
  void w.read(
    key,
    async (git) => {
      try {
        return await previewUndo(git, target);
      } catch (e) {
        return String(e);
      }
    },
    (result) => (typeof result === "string" ? error.set(result) : preview.set(result)),
  );
  cleanup(() => w.cancel(key));
  function submit() {
    const plan = preview();
    if (!plan || w.writing() || w.busy().includes("Changes")) return;
    close();
    void w.write(key, async (git) => {
      await undoCommit(git, target, plan.parent);
      w.focusAfterWrite();
      w.sidebar.set(true);
      w.activatePanel("Changes");
      w.recoveredMessage.set(plan.message);
    });
  }
  return (
    <Modal label={t(key)} width={450} close={close}>
      <ModalHeading icon="ArrowLeft" text={t(key)} />
      <View selectable class="gap-3">
        <Label mono text={target.branch.slice(11) + " · " + shortSha(target.sha)} />
        <If
          when={preview()}
          else={
            <Label wrap tone={error() ? "negative" : "muted"} text={error() || t("Loading…")} />
          }
        >
          {(plan) => (
            <>
              <Label bold text={plan().message.split("\n")[0]} />
              <Label
                tone="muted"
                text={
                  t("Files") + " " + plan().count + "   +" + plan().added + "   −" + plan().deleted
                }
              />
              <Label
                wrap
                text={t(
                  "Keep changes staged and restore the message. Existing drafts take priority.",
                )}
              />
              <Label
                wrap
                tone="modified"
                text={t(
                  "Only local tracking data was checked. Confirm this commit was never published.",
                )}
              />
            </>
          )}
        </If>
      </View>
      <ModalFooter class="flex-row justify-end gap-2">
        <Button dialog label="Cancel" action={close} />
        <Button
          dialog
          primary
          dialogKey="enter"
          label="Undo Commit"
          disabled={!preview() || !!w.writing() || w.busy().includes("Changes")}
          action={submit}
        />
      </ModalFooter>
    </Modal>
  );
}
