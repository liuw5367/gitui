import { Check } from "../ui/Check";
import { t } from "../settings/i18n";
import { Menu } from "nsh/desktop";
import type { ContextMenuEvent } from "nsh/types";
import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { Button, fieldStyle, Label } from "../ui/Controls";
import { changeStash } from "../git/stashHistory";
import { saveStash, type Stash } from "../git/stash";
import type { Workbench } from "./workbench";

export function stashMenu(w: Workbench, stash: Stash, e: ContextMenuEvent) {
  void Menu.popup(
    (["Apply", "Pop", "Drop"] as const).map((action) => ({
      label: t(action),
      disabled: !!w.writing() || !!w.pending(),
      onSelect: () => w.stashAction.set({ stash, action }),
    })),
    e.pagePosition,
  ).catch((err) => w.errors.update((old) => ({ ...old, Menu: String(err) })));
}

export function StashConfirmation(p: {
  w: Workbench;
  request: NonNullable<ReturnType<Workbench["stashAction"]>>;
}) {
  const w = p.w,
    req = p.request;
  const name = signal(""),
    include = signal(req.action === "Save" && w.files().every((f) => f.source === "untracked"));
  const disabled = () =>
    !!w.writing() ||
    !!w.pending() ||
    w.busy().includes("Changes") ||
    w.files().some((f) => f.source === "conflict") ||
    (req.action === "Save"
      ? !w.files().some((f) => include() || f.source !== "untracked")
      : req.action !== "Drop" && w.files().some((f) => f.source !== "untracked"));
  const close = () => w.stashAction.set(null);
  function execute() {
    if (disabled()) return;
    close();
    void w.write(req.action + " stash", async (git) => {
      if (req.action === "Save") {
        const message = name().trim();
        await saveStash(git, "Manual" + (message ? " · " + message : ""), include());
      } else await changeStash(git, req.stash, req.action);
    });
  }
  return (
    <>
      <View class="absolute inset-0 bg-black/10" onPress={close} />
      <View
        class="absolute self-center p-4 gap-3 rounded-xl shadow-lg"
        style={{
          top: 52,
          width: 420,
          backgroundColor: colors().canvas,
          borderWidth: 1,
          borderColor: colors().line,
        }}
      >
        <Label
          text={
            t(req.action) +
            (req.action === "Save" ? " · " + t("Stashes") : " · stash@{" + req.stash.index + "}")
          }
          size="title"
          bold
        />
        <If
          when={req.action === "Save"}
          else={<Label text={req.action !== "Save" ? req.stash.title : ""} tone="muted" />}
        >
          <Input
            autoFocus
            onSubmit={execute}
            accessibilityLabel="Stash name"
            placeholder={t("Stash name")}
            value={name()}
            onChange={(e) => name.set(e.value)}
            style={fieldStyle()}
          />
          <View class="flex-row">
            <Check
              label="Include untracked"
              checked={!!include()}
              action={() => include.set(!include())}
            />
          </View>
        </If>
        <If when={req.action === "Drop"}>
          <Label text={t("Drop this stash permanently?")} tone="negative" />
        </If>
        <View class="flex-row justify-end gap-2">
          <Button label="Cancel" action={close} />
          <Button label={"Confirm " + req.action} primary disabled={disabled()} action={execute} />
        </View>
      </View>
    </>
  );
}
