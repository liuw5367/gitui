import { identity } from "../ui/files/tree";
import { cleanup, computed, effect, keymap, signal, View } from "nsh";
import {
  MenuButton,
  Checkbox,
  type DiffHunkBounds,
  type DiffHunk,
  type DiffLineRange,
  type DiffViewRef,
} from "nsh/base";
import { colors, layout } from "../design/theme";
import { boxStyle, Mark, selectionState } from "../ui/Check";
import { Icon } from "../ui/Icon";
import { t } from "../settings/i18n";
import { barHeight, toolbarTop, visibleChanges } from "../ui/diff/floating";
import { Button, Label, Hint } from "../ui/Controls";
import { useCopy } from "../ui/Copy";
import { FeedbackContext } from "../ui/Feedback";
import { editGroups, ranges, selectedIds } from "../ui/diff/selection";
import { parsePatch, selectedPatch, type PartialAction } from "../git/partial";
import type { Workbench } from "./workbench";

type Target = { rows: DiffLineRange[]; hunk?: number };

export function diffActions(w: Workbench, restoreActions: () => void) {
  const copy = useCopy(),
    notify = FeedbackContext();
  const target = signal<Target | null>(null);
  const confirm = signal(false);
  let view: DiffViewRef | undefined;
  let serial = 0;
  function select(next: Target | null) {
    overTools = false;
    serial++;
    confirm.set(false);
    target.set(next);
  }
  const bounds = signal<DiffHunkBounds[]>([]),
    hunks = signal<DiffHunk[]>([]);
  const size = signal({ width: 0, height: 0 }),
    offset = signal(0);
  const visible = computed(() => visibleChanges(bounds(), offset(), size().height));
  const rail = () =>
    !!w.preview().patch && w.active()?.status === "M" && (index() || w.active()?.source === "work");
  const local = signal(new Set<number>());
  const edits = computed(() => {
    const patch = w.preview().patch;
    if (patch && hunks().length && writable()) {
      try {
        return editGroups(parsePatch(patch), hunks());
      } catch (error) {
        return { groups: [], ids: [], error: String(error) };
      }
    }
    return { groups: [], ids: [] };
  });
  const checked = computed(() => {
    const file = w.active();
    if (!file || w.lists().staging) return local();
    const id = identity(file),
      part = w.parts().get(id);
    if (part) return part.preview === w.preview().patch ? part.ids : new Set<number>();
    return new Set(w.checked().has(id) ? edits().ids : []);
  });
  function state(index: number) {
    const ids = edits().groups[index] ?? [];
    return selectionState(ids.filter((id) => checked().has(id)).length, ids.length);
  }
  function check(next: Set<number>) {
    if (w.lists().staging) return local.set(next);
    const file = w.active(),
      preview = w.preview().patch;
    if (!file || !preview || busy()) return;
    w.setPart(
      identity(file),
      next.size
        ? { preview, context: w.diffOptions().context, ids: next, total: edits().ids.length }
        : undefined,
    );
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pinned = false;
  let overTools = false;
  function reset() {
    hold();
    pinned = false;
    local.set(new Set());
    bounds.set([]);
    hunks.set([]);
    offset.set(0);
    view = undefined;
    select(null);
  }
  cleanup(reset);
  function attach(node: DiffViewRef) {
    reset();
    view = node;
    // 初次布局事件可能早于 ref 回调。重新读取边界，避免 reset 清掉首屏可点击区域。
    void Promise.all([node.hunks(), node.hunkBounds()])
      .then(([data, boxes]) => {
        if (view !== node) return;
        hunks.set(data);
        if (!bounds().length) bounds.set(boxes);
      })
      .catch((error) => {
        if (view === node) notify(String(error), true);
      });
  }
  function clear() {
    hold();
    pinned = false;
    view?.setSelectedLines(null);
    select(null);
  }
  function line(range: DiffLineRange | null) {
    const changed =
      range &&
      hunks().some(
        (h) =>
          h.file === 0 &&
          ranges(h).some(
            (r) => r.side === range.side && r.start <= range.end && range.start <= r.end,
          ),
      );
    pinned = !!changed;
    select(range && changed ? { rows: [range] } : null);
  }
  effect(() => {
    if (target()) return keymap.bind("escape", clear);
  });
  function hunk(h: DiffHunk) {
    if (target()?.hunk === h.index) return;
    if (target() && target()?.hunk === undefined) view?.setSelectedLines(null);
    select({ rows: ranges(h), hunk: h.index });
  }
  function toggle(h: DiffHunk) {
    hold();
    const next = new Set(checked());
    const rows = edits();
    if (!rows.groups[h.index])
      return notify(("error" in rows && rows.error) || "Unsupported patch", true);
    const remove = state(h.index) === true;
    for (const id of rows.groups[h.index])
      if (remove) next.delete(id);
      else next.add(id);
    check(next);
    pinned = true;
    hunk(h);
  }
  function scroll(y: number) {
    if (y === offset()) return;
    offset.set(y);
    if (target()?.hunk !== undefined) clear();
  }
  function leave() {
    if (pinned || confirm() || !target() || timer !== undefined || target()?.hunk === undefined)
      return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!pinned && !confirm()) select(null);
    }, 160);
  }
  function hold() {
    clearTimeout(timer);
    timer = undefined;
  }
  function hover(y: number) {
    if (overTools || !rail() || confirm() || busy() || (target() && target()?.hunk === undefined))
      return;
    const row = visible().find((r) => y >= r.top && y < r.bottom);
    if (!row) {
      if (!pinned) leave();
      return;
    }
    hold();
    if (pinned && target()?.hunk === row.index) return;
    pinned = false;
    const h = hunks()[row.index];
    if (h) hunk(h);
  }
  function selectSide(range: DiffLineRange) {
    view?.setSelectedLines(range);
    line(range);
  }
  const regular = () => !w.expandedDiff() && !w.diffOptions().ignore && w.active()?.status === "M";
  const index = () => w.active()?.source === "index";
  const writable = () => regular() && (index() || w.active()?.source === "work") && !w.pending();
  const busy = () => !!w.writing() || w.busy().includes("Changes") || w.lines();
  async function run(
    action: PartialAction | "Copy patch" | "Copy text" | "Include lines" | "Exclude lines",
    batch = false,
  ) {
    const node = view,
      item = target(),
      file = w.active(),
      patch = w.preview().patch;
    if (!node || !item || !file || !patch) return;
    const token = ++serial;
    const context = w.diffOptions().context;
    try {
      if (action === "Copy text") {
        const text = await node.selectedText();
        if (token === serial) await copy(text);
        return;
      }
      if (!regular()) return;
      const parsed = parsePatch(patch);
      const ids = batch ? checked() : await selectedIds(node, parsed, item.rows);
      if (serial !== token || file !== w.active() || patch !== w.preview().patch || !regular())
        return;
      if (action === "Copy patch") return await copy(selectedPatch(parsed, ids, false));
      if (!writable() || busy()) return;
      if (action === "Include lines" || action === "Exclude lines") {
        const next = new Set(checked());
        for (const id of ids)
          if (action === "Include lines") next.add(id);
          else next.delete(id);
        check(next);
        return;
      }
      if (action === "Discard lines" && !confirm()) {
        confirm.set(true);
        return;
      }
      clear();
      await w.applyPartial(file, patch, context, ids, action);
    } catch (error) {
      if (serial === token) notify(String(error), true);
    }
  }

  function anchor(item: Target) {
    if (item.hunk !== undefined) return item.hunk;
    return (
      hunks().find((h) =>
        ranges(h).some((r) =>
          item.rows.some((s) => s.side === r.side && s.start <= r.end && s.end >= r.start),
        ),
      )?.index ?? -1
    );
  }
  const narrow = () => size().width < 330;
  const stage = () => (index() ? "Unstage lines" : "Stage lines");
  function editorRow(item: Target) {
    const file = w.active();
    return file?.source === "work" &&
      file.status !== "D" &&
      !file.binary &&
      !file.submodule &&
      !w.fileDrafts.has(file.path) &&
      !busy()
      ? item.rows.find((row) => row.side === "new")
      : undefined;
  }
  async function openEditor(item: Target) {
    const row = editorRow(item),
      node = view,
      file = w.active(),
      patch = w.preview().patch;
    if (!row || !node || !file) return;
    try {
      const line = await node.lineInfo("new", row.start);
      // Diff 内部下标不含补丁偏移。只接受仍属于当前预览的新侧实际文件行号。
      if (
        node !== view ||
        file !== w.active() ||
        patch !== w.preview().patch ||
        target() !== item ||
        !editorRow(item)
      )
        return;
      if (line?.file === 0 && line.side === "new" && line.number > 0)
        w.openEditor(file.path, line.number);
    } catch (error) {
      if (node === view && file === w.active()) notify(String(error), true);
    }
  }
  function menu(item: Target) {
    const entries: string[] = [];
    if (item.hunk === undefined) entries.push("Copy text");
    else
      for (const r of item.rows)
        entries.push(r.side === "old" ? "Select deletions" : "Select additions");
    if (item.hunk === undefined && writable() && !w.lists().staging)
      entries.push("Include lines", "Exclude lines");
    if (editorRow(item)) entries.push("Open line in editor");
    if (regular()) entries.push("Copy patch");
    if (writable() && !index() && narrow()) entries.push("Discard…");
    if (writable() && !w.lists().staging) entries.push(stage());
    if (writable() && checked().size) entries.push(index() ? "Unstage checked" : "Stage checked");
    if (checked().size) entries.push("Clear checked");
    return entries.map((id) => ({ id, label: t(id) }));
  }
  function choose(id: string, item: Target) {
    hold();
    pinned = true;
    if (id === "Open line in editor") return void openEditor(item);
    if (id === "Clear checked") return void check(new Set());
    if (id === "Stage checked" || id === "Unstage checked") return void run(stage(), true);
    if (id === "Stage lines" || id === "Unstage lines") return void run(id);
    if (id === "Discard…") return void run("Discard lines");
    if (
      id === "Copy patch" ||
      id === "Copy text" ||
      id === "Include lines" ||
      id === "Exclude lines"
    )
      return void run(id);
    const r = item.rows.find((r) => r.side === (id === "Select additions" ? "new" : "old"));
    if (r) selectSide(r);
  }
  const toolbarHeight = () => Math.max(barHeight, layout.search + 2);
  const position = computed(() => {
    const item = target();
    return item ? toolbarTop(visible(), anchor(item), size().height, toolbarHeight()) : null;
  });
  const checkLabel = () =>
    w.lists().staging
      ? index()
        ? "Select for unstaging"
        : "Select for staging"
      : "Include in commit";
  function allIncluded(item: Target) {
    return item.hunk !== undefined && state(item.hunk) === true;
  }
  function Floating() {
    return (
      <>
        <If when={rail()}>
          <Each of={visible()}>
            {(row) => (
              <Checkbox
                disabled={busy() || !!w.pending()}
                checked={state(row().index) === true}
                indeterminate={state(row().index) === "mixed"}
                accessibilityLabel={checkLabel() + " " + (row().index + 1)}
                class="absolute items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10"
                tooltip={<Hint label={writable() ? checkLabel() : "Restore change actions"} />}
                style={{ left: 0, top: Math.max(0, row().top), width: 22, height: 20 }}
                onChange={() => {
                  const h = hunks()[row().index];
                  if (!h || busy() || w.pending()) return;
                  if (writable()) toggle(h);
                  else restoreActions();
                }}
                indicatorClass="items-center justify-center"
                indicatorStyle={boxStyle(state(row().index))}
                indicator={<Mark state={state(row().index)} />}
              />
            )}
          </Each>
        </If>
        <If when={position() !== null}>
          <Tools />
        </If>
      </>
    );
  }
  // 整屏都是修改时借用文件标题栏，避免盖住任何一行增删内容。
  function HeaderActions() {
    return (
      <If when={position() === null && target()}>
        <Tools />
      </If>
    );
  }
  function Tools() {
    return (
      <If when={target()}>
        {(item) => (
          <View
            class="absolute flex-row items-center"
            accessibilityLabel="Change actions"
            onMouseEnter={() => {
              overTools = true;
              hold();
            }}
            onMouseLeave={() => {
              overTools = false;
              leave();
            }}
            style={{
              right: position() === null ? 38 : 13,
              top: position() ?? 5,
              height: toolbarHeight(),
              borderRadius: 8,
              overflow: "hidden",
              backgroundColor: colors().canvas,
              borderColor: colors().line,
              borderWidth: 1,
            }}
          >
            <If when={confirm()}>
              <Button
                iconSize={12}
                labelSize="small"
                small
                label="Confirm discard"
                icon="RotateCcwClock"
                disabled={busy()}
                action={() => void run("Discard lines")}
              />
            </If>
            <If when={!confirm()}>
              <If when={rail() && !writable() && !w.pending()}>
                <Button
                  iconSize={12}
                  labelSize="small"
                  small
                  icon="RotateCcwClock"
                  label="Restore change actions"
                  action={restoreActions}
                />
              </If>
              <If when={writable()}>
                <Button
                  iconSize={12}
                  labelSize="small"
                  small
                  label={
                    w.lists().staging
                      ? checked().size
                        ? index()
                          ? "Unstage checked"
                          : "Stage checked"
                        : index()
                          ? "Unstage"
                          : "Stage"
                      : allIncluded(item())
                        ? "Exclude from commit"
                        : "Include in commit"
                  }
                  icon={w.lists().staging ? (index() ? "Minus" : "Plus") : "Check"}
                  disabled={busy()}
                  action={() => {
                    if (w.lists().staging) {
                      void run(stage(), checked().size > 0);
                    } else {
                      void run(allIncluded(item()) ? "Exclude lines" : "Include lines");
                    }
                  }}
                />
                <If when={!w.lists().staging}>
                  <Button
                    iconSize={12}
                    labelSize="small"
                    small
                    label={index() ? "Unstage" : "Stage"}
                    icon={index() ? "Minus" : "Plus"}
                    disabled={busy()}
                    action={() => void run(stage())}
                  />
                </If>
                <If when={!index() && !narrow()}>
                  <Button
                    iconSize={12}
                    labelSize="small"
                    small
                    label="Discard…"
                    icon="RotateCcwClock"
                    disabled={busy()}
                    action={() => void run("Discard lines")}
                  />
                </If>
              </If>
              <MenuButton
                accessibilityLabel="More change actions"
                items={menu(item())}
                onSelect={(e) => choose(e.id, item())}
                class="flex-row items-center gap-1 px-2 rounded hover:bg-black/5 dark:hover:bg-white/10"
                style={{ height: layout.search }}
                tooltip={<Hint label="More" />}
              >
                <Icon name="Ellipsis" size={12} color={colors().ink} />
                <If when={!narrow()}>
                  <Label text={t("More")} size="small" />
                </If>
              </MenuButton>
            </If>
            <Button
              iconSize={12}
              labelSize="small"
              compact
              small
              label="Clear selection"
              icon="X"
              action={clear}
            />
          </View>
        )}
      </If>
    );
  }
  return {
    hunks,
    attach,
    reset,
    line,
    Floating,
    HeaderActions,
    rail,
    bounds,
    size,
    scroll,
    hover,
    leave,
    clear,
  };
}
