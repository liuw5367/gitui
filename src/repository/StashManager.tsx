import { pickerEscape } from "../ui/listNavigation";
import { selectionIssue, saveSelectedStash } from "../git/selectedStash";
import { Heading, surface, shade, footer, dialogField } from "../ui/Dialog";
import { Check } from "../ui/Check";
import { t } from "../settings/i18n";
import { Menu } from "nsh/desktop";
import type { ContextMenuEvent } from "nsh/types";
import { computed, List, signal, View } from "nsh";
import { Input } from "nsh/base";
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
  const selection = req.action === "Save" ? req.selection : undefined;
  const scope = () => selection?.files ?? w.files();
  const whole = signal(false);

  const name = signal(""),
    include = signal(req.action === "Save" && scope().every((f) => f.source === "untracked"));
  const selected = computed(() => scope().filter((f) => include() || f.source !== "untracked"));
  const issue = computed(() =>
    selection
      ? w.commitState() !== selection.state
        ? t("File changed. Select changes again.")
        : t(selectionIssue(selected(), selection.state))
      : "",
  );
  const outside = new Set(selection?.whole);
  const disabled = () =>
    !!issue() ||
    (!!selection?.whole.length && !whole()) ||
    !!w.writing() ||
    !!w.pending() ||
    w.busy().includes("Changes") ||
    w.files().some((f) => f.source === "conflict") ||
    (req.action === "Save"
      ? !scope().some((f) => include() || f.source !== "untracked")
      : req.action !== "Drop" && w.files().some((f) => f.source !== "untracked"));
  const close = () => w.stashAction.set(null);
  const composing = pickerEscape(close);
  function execute() {
    if (disabled()) return;
    const paths = selection ? new Set(selected().map((file) => file.path)) : null;
    const includeUntracked = include(),
      confirmed = whole(),
      message = name().trim();
    close();
    if (req.action === "Save") {
      void w.write(
        "Save stash",
        async (git) => {
          const title = "Manual" + (message ? " · " + message : "");
          if (selection && paths) {
            await saveSelectedStash(git, selection, title, includeUntracked, confirmed);
            // 已储藏的部分勾选不应在刷新时被当作外部编辑，其余文件继续保留提交范围。
            const kept = new Set(w.checked());
            for (const path of paths)
              for (const source of ["work", "untracked", "index"]) kept.delete(source + ":" + path);
            w.checkFiles(kept);
          } else await saveStash(git, title, includeUntracked);
        },
        !!selection,
      );
    } else runStash(w, req.stash, req.action);
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View class="absolute self-center gap-3 shadow-lg" style={{ ...surface(), width: 420 }}>
        <Heading
          icon="Archive"
          text={
            selection
              ? t("Stash Selected Changes…") + " · " + selected().length
              : t(req.action) +
                (req.action === "Save"
                  ? " · " + t("Stashes")
                  : " · stash@{" + req.stash.index + "}")
          }
        />
        <If
          when={req.action === "Save"}
          else={<Label text={req.action !== "Save" ? req.stash.title : ""} tone="muted" />}
        >
          <Input
            autoFocus
            onCompositionChange={(e) => composing.set(e.composing)}
            onSubmit={() => {
              if (!composing() && req.action === "Save") execute();
            }}
            accessibilityLabel="Stash name"
            placeholder={t("Stash name")}
            value={name()}
            onChange={(e) => name.set(e.value)}
            style={dialogField()}
          />
          <If when={!!selection && selected().length > 0}>
            <List
              each={selected()}
              style={{ height: Math.min(5, selected().length) * 24 }}
              estimatedItemSize={24}
              keyExtractor={(f) => f.path}
            >
              {(file) => (
                <View class="flex-row items-center gap-2" style={{ height: 24 }}>
                  <Label mono text={file().status} tone="muted" />
                  <Label
                    grow
                    mono
                    text={file().path}
                    tone={outside.has(file().path) ? "negative" : "muted"}
                  />
                </View>
              )}
            </List>
          </If>
          <If when={!selection || scope().some((f) => f.source === "untracked")}>
            <View class="flex-row">
              <Check
                label="Include untracked"
                checked={!!include()}
                action={() => include.set(!include())}
              />
            </View>
          </If>
          <If when={!!selection?.whole.length}>
            <Label
              tone="negative"
              text={t("Includes edits outside this selection") + " · " + outside.size}
            />
            <Check
              label="Stash entire files"
              checked={whole()}
              action={() => whole.set(!whole())}
            />
          </If>
          <If when={!!issue()}>
            <Label tone="negative" text={issue()} />
          </If>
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
