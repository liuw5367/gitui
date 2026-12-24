import { Heading, surface, shade, footer, dialogField } from "../ui/Dialog";
import { Check } from "../ui/Check";
import { t } from "../settings/i18n";
import { Menu } from "nsh/desktop";
import type { ContextMenuEvent } from "nsh/types";
import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { saveStash, type Stash } from "../git/stash";
import { runStash } from "./stashRun";
import type { Workbench } from "./workbench";

export function stashMenu(w: Workbench, stash: Stash, e: ContextMenuEvent) {
  void Menu.popup(
    (["Apply", "Pop", "Drop"] as const).map((action) => ({
      label: t(action),
      disabled: !!w.writing() || !!w.pending(),
      onSelect: () =>
        action === "Drop" ? w.stashAction.set({ stash, action }) : runStash(w, stash, action),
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
    if (req.action === "Save") {
      void w.write("Save stash", async (git) => {
        const message = name().trim();
        await saveStash(git, "Manual" + (message ? " · " + message : ""), include());
      });
    } else runStash(w, req.stash, req.action);
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View class="absolute self-center gap-3 shadow-lg" style={{ ...surface(), width: 420 }}>
        <Heading
          icon="Archive"
          text={
            t(req.action) +
            (req.action === "Save" ? " · " + t("Stashes") : " · stash@{" + req.stash.index + "}")
          }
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
            style={dialogField()}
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
        <View class="flex-row justify-end items-center gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            label={"Confirm " + req.action}
            primary
            disabled={disabled()}
            action={execute}
          />
        </View>
      </View>
    </>
  );
}
