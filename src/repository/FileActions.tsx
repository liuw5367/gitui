import { Hint } from "../ui/Controls";
import { t } from "../settings/i18n";
import { View } from "nsh";
import { MenuButton } from "nsh/base";
import { changeFiles } from "../git/write";
import type { Change } from "../git/parse";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import { Button, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function FileActions(p: { w: Workbench }) {
  const w = p.w;
  const pending = w.discard;
  function execute(action: string, files: Change[]) {
    pending.set([]);
    void w.write(action, async (git) => {
      await changeFiles(git, files, action);
    });
  }
  return (
    <>
      <MenuButton
        tooltip={<Hint label="Checked file actions" />}
        accessibilityLabel="Checked file actions"
        disabled={
          w.files().some((f) => f.source === "conflict") ||
          !w.checked().size ||
          !!w.writing() ||
          w.parts().size > 0
        }
        style={{ width: 26, height: 28 }}
        class="items-center justify-center"
        items={[
          {
            id: "Stage",
            label: t("Stage"),
            disabled: w.included().some((f) => f.source === "index"),
          },
          {
            id: "Unstage",
            label: t("Unstage"),
            disabled: w.included().some((f) => f.source !== "index"),
          },
          {
            id: "Ignore",
            label: t("Add to .gitignore"),
            disabled: w.included().some((f) => f.source !== "untracked"),
          },
          {
            id: "Discard",
            label: t("Discard unstaged changes…"),
            destructive: true,
            disabled: w
              .included()
              .some((f) => f.source !== "work" || !["M", "D", "T"].includes(f.status)),
          },
        ]}
        onSelect={(e) => {
          if (e.id !== "Discard") return execute(e.id, w.included());
          w.discardAction.set("Discard");
          pending.set(w.included());
        }}
      >
        <Icon name="Ellipsis" color={w.checked().size ? colors().ink : colors().muted} />
      </MenuButton>
    </>
  );
}

export function ConfirmDiscard(p: { w: Workbench }) {
  const pending = p.w.discard;
  const action = p.w.discardAction;
  const description = () =>
    action() === "Delete"
      ? t("Delete untracked files?")
      : action() === "Reset"
        ? t("Reset unstaged changes to the index?")
        : "Discard " + pending().length + " unstaged changes?";
  return (
    <If when={pending().length}>
      <View
        class="p-3 justify-center gap-2"
        style={{ backgroundColor: colors().canvas, zIndex: 10 }}
      >
        <Label text={description()} bold tone="negative" />
        <Label
          text={pending()
            .map((file) => file.path)
            .join(", ")}
        />
        <Label text={t("Cannot be undone.")} />
        <Button label="Cancel" action={() => pending.set([])} />
        <Button
          label={
            action() === "Delete"
              ? "Delete files"
              : action() === "Reset"
                ? "Reset files"
                : "Discard changes"
          }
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
