import { t } from "../settings/i18n";
import { View } from "nsh";
import { changeFiles } from "../git/write";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function ConfirmDiscard(p: { w: Workbench }) {
  const pending = p.w.discard;
  const action = p.w.discardAction;
  const description = () =>
    action() === "Delete" ? t("Delete untracked files?") : t("Discard selected changes?");
  return (
    <If when={pending().length}>
      <View
        class="p-3 justify-center gap-2"
        style={{ backgroundColor: colors().canvas, zIndex: 10 }}
      >
        <Label text={description()} bold tone="negative" />
        <If when={pending().length > 1}>
          <Label text={t("Files") + " · " + new Set(pending().map((f) => f.path)).size} bold />
        </If>
        <Label
          text={pending()
            .map((file) =>
              action() === "Discard Changes"
                ? file.path + " · " + t(file.source === "index" ? "Staged" : "Unstaged")
                : file.path,
            )
            .join(", ")}
        />
        <If when={action() === "Discard Changes"}>
          <If when={pending().some((f) => f.source === "work")}>
            <Label
              text={t(
                p.w.lists().staging
                  ? "Unstaged files will be restored from the index."
                  : "Selected files will be restored from HEAD.",
              )}
            />
          </If>
          <If when={pending().some((f) => f.source === "index")}>
            <Label
              text={t("Unselected changes will be preserved. Otherwise the operation will stop.")}
            />
          </If>
        </If>
        <Label text={t("Cannot be undone.")} />
        <Button label="Cancel" action={() => pending.set([])} />
        <Button
          label={action() === "Delete" ? "Delete files" : "Discard Changes"}
          primary
          dialogKey="enter"
          disabled={!!p.w.writing() || !!p.w.pending() || p.w.busy().includes("Changes")}
          action={() => {
            const files = pending(),
              operation = action();
            pending.set([]);
            void p.w.write(operation, async (git) => {
              await changeFiles(git, files, operation);
            });
          }}
        />
      </View>
    </If>
  );
}
