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
    action() === "Delete" ? t("Delete untracked files?") : t("Rollback selected changes?");
  return (
    <If when={pending().length}>
      <View
        class="p-3 justify-center gap-2"
        style={{ backgroundColor: colors().canvas, zIndex: 10 }}
      >
        <Label text={description()} bold tone="negative" />
        <Label
          text={pending()
            .map((file) =>
              action() === "Rollback Changes"
                ? file.path + " · " + t(file.source === "index" ? "Staged" : "Unstaged")
                : file.path,
            )
            .join(", ")}
        />
        <If when={action() === "Rollback Changes"}>
          <If when={pending().some((f) => f.source === "work")}>
            <Label text={t("Unstaged files will be restored from the index.")} />
          </If>
          <If when={pending().some((f) => f.source === "index")}>
            <Label text={t("Unselected changes will be kept, or rollback will stop.")} />
          </If>
        </If>
        <Label text={t("Cannot be undone.")} />
        <Button label="Cancel" action={() => pending.set([])} />
        <Button
          label={action() === "Delete" ? "Delete files" : "Rollback Changes"}
          primary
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
