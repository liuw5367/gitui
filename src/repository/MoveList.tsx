import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { t } from "../settings/i18n";
import { Check } from "../ui/Check";
import { Button, Label } from "../ui/Controls";
import { shade, surface, dialogField, footer } from "../ui/Dialog";
import { pickerEscape } from "../ui/listNavigation";
import { ActionPicker } from "./ActionPicker";
import type { Workbench } from "./workbench";
import type { Change } from "../git/parse";
import type { Lists } from "./changelists";

export type MoveRequest = {
  paths: string[];
  create?: boolean;
  block?: { file: Change; preview: string; ids: number[]; owner?: string };
};
export function validListName(state: Lists, name: string) {
  const title = name.trim().toLowerCase();
  return (
    !!title &&
    ![
      "Conflicts",
      "Untracked Files",
      "Changes",
      t("Changes"),
      "Default Changelist",
      ...state.lists.map((l) => l.title),
    ].some((v) => v.toLowerCase() === title)
  );
}
export function MoveList(p: { w: Workbench; request: MoveRequest }) {
  const w = p.w,
    req = p.request,
    base = w.commitState(),
    state = w.lists();
  const close = () => w.moveDialog.set(null);
  const create = signal(!!req.create);
  const owners = new Map(state.assignments);
  const current = (id: string) =>
    req.block
      ? req.block.owner === id
      : req.paths.every((path) => !w.splits().has(path) && owners.get(path) === id);
  const label = req.block
    ? "Move Change to"
    : req.paths.some((path) => w.splits().has(path))
      ? "Move Entire File to"
      : "Move to Changelist";
  function apply(id: string, next = state) {
    close();
    // 搜索期间发生刷新或切换仓库时，旧文件范围不能用于新的工作区。
    if (!base || base !== w.commitState() || state !== w.lists() || w.writing() || state.staging) {
      w.errors.update((old) => ({ ...old, Changelist: t("File changed. Select changes again.") }));
      return;
    }
    if (req.block) w.moveBlock(req.block.file, req.block.preview, req.block.ids, id, next);
    else w.moveFiles(req.paths, id, next);
  }
  function add(title: string, active: boolean) {
    if (!validListName(state, title)) return;
    let key = Date.now();
    while (state.lists.some((l) => l.id === String(key))) key++;
    const id = String(key);
    apply(id, {
      ...state,
      active: active ? id : state.active,
      lists: [...state.lists, { id, title: title.trim() }],
    });
  }
  const rows = state.lists.map((l) => ({
    id: l.id,
    title: l.id === "default" ? t(l.title) : l.title,
    keywords: l.description ?? "",
    detail: current(l.id) ? "✓" : "",
    run: () => (current(l.id) ? close() : apply(l.id)),
  }));
  rows.push({
    id: "new",
    title: t("New Changelist…"),
    detail: "",
    keywords: "",
    run: () => create.set(true),
  });
  return (
    <If
      when={create()}
      else={
        <ActionPicker
          label={label}
          rows={rows}
          close={close}
          hint={
            req.block?.file.path ??
            req.paths.slice(0, 3).join(", ") + (req.paths.length > 3 ? " …" : "")
          }
        />
      }
    >
      {() => <NewList close={close} add={add} state={state} />}
    </If>
  );
}
function NewList(p: {
  close: () => void;
  add: (title: string, active: boolean) => void;
  state: Lists;
}) {
  const title = signal(""),
    active = signal(false),
    add = () => p.add(title(), active());
  const composing = pickerEscape(p.close);
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={p.close} />
      <View class="absolute self-center gap-3 shadow-lg" style={{ ...surface(), width: 360 }}>
        <Label text={t("New Changelist…")} bold />
        <Input
          autoFocus
          accessibilityLabel="List name"
          style={dialogField()}
          value={title()}
          onChange={(e) => title.set(e.value)}
          onCompositionChange={(e) => composing.set(e.composing)}
          onSubmit={() => {
            if (!composing()) add();
          }}
        />
        <Check
          label="Set Active Changelist"
          checked={active()}
          action={() => active.set(!active())}
        />
        <View class="flex-row justify-end gap-2" style={footer()}>
          <Button dialog label="Cancel" action={p.close} />
          <Button
            dialog
            primary
            label="Add"
            disabled={!validListName(p.state, title())}
            action={add}
          />
        </View>
      </View>
    </>
  );
}
