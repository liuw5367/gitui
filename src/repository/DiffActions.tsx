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
import { colors } from "../design/theme";
import { boxStyle, Mark } from "../ui/Check";
import { Icon } from "../ui/Icon";
import { t } from "../settings/i18n";
import { barHeight, toolbarTop, visibleChanges } from "../ui/diff/floating";
import { Button, Label, Hint } from "../ui/Controls";
import { useCopy } from "../ui/Copy";
import { FeedbackContext } from "../ui/Feedback";
import { ranges, selectedIds } from "../ui/diff/selection";
import { parsePatch, partial, selectedPatch, type PartialAction } from "../git/partial";
import type { Workbench } from "./workbench";

type Target = { rows: DiffLineRange[]; hunk?: number };

export function diffActions(w: Workbench) {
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
  const local = signal(new Set<number>());
  const checked = computed(() => {
    const file = w.active();
    if (!file || w.lists().staging) return local();
    const id = identity(file),
      part = w.parts().get(id);
    if (part) return part.preview === w.preview().patch ? part.hunks : new Set<number>();
    return new Set(w.checked().has(id) ? hunks().map((h) => h.index) : []);
  });
  let checkToken = 0;
  async function check(next: Set<number>) {
    const token = ++checkToken;
    if (w.lists().staging) return local.set(next);
    const file = w.active(),
      preview = w.preview().patch,
      node = view;
    if (!file || !preview || !node || busy()) return;
    const id = identity(file),
      context = w.diffOptions().context,
      previous = w.checked();
    if (!next.size) return w.setPart(id);
    try {
      const rows = hunks()
        .filter((h) => next.has(h.index))
        .flatMap(ranges);
      const ids = await selectedIds(node, parsePatch(preview), rows);
      if (
        token !== checkToken ||
        view !== node ||
        file !== w.active() ||
        w.preview().patch !== preview ||
        w.lists().staging ||
        w.checked() !== previous ||
        busy()
      )
        return;
      w.setPart(id, { preview, context, ids, hunks: next, total: hunks().length });
    } catch (error) {
      if (token === checkToken) notify(String(error), true);
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pinned = false;
  let overTools = false;
  function reset() {
    hold();
    pinned = false;
    checkToken++;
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
    void node
      .hunks()
      .then((data) => {
        if (view === node) hunks.set(data);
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
    pinned = !!range;
    select(range ? { rows: [range] } : null);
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
    if (!next.delete(h.index)) next.add(h.index);
    void check(next);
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
    if (
      overTools ||
      !writable() ||
      confirm() ||
      busy() ||
      (target() && target()?.hunk === undefined)
    )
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
  async function run(action: PartialAction | "Copy patch" | "Copy text", batch = false) {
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
      const rows = batch
        ? hunks()
            .filter((h) => checked().has(h.index))
            .flatMap(ranges)
        : item.rows;
      const ids = await selectedIds(node, parsed, rows);
      if (serial !== token || file !== w.active() || patch !== w.preview().patch || !regular())
        return;
      if (action === "Copy patch") return await copy(selectedPatch(parsed, ids, false));
      if (!writable() || busy()) return;
      if (action === "Discard lines" && !confirm()) {
        confirm.set(true);
        return;
      }
      clear();
      await w.write(
        action,
        async (git) => {
          await partial(git, file, patch, context, ids, action);
          if (w.parts().has(identity(file))) w.setPart(identity(file));
        },
        true,
      );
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
  function menu(item: Target) {
    const entries: string[] = [];
    if (item.hunk === undefined) entries.push("Copy text");
    else
      for (const r of item.rows)
        entries.push(r.side === "old" ? "Select deletions" : "Select additions");
    if (regular()) entries.push("Copy patch");
    if (writable() && !index() && narrow()) entries.push("Discard…");
    if (writable() && checked().size) entries.push(index() ? "Unstage checked" : "Stage checked");
    if (checked().size) entries.push("Clear checked");
    return entries.map((id) => ({ id, label: t(id) }));
  }
  function choose(id: string, item: Target) {
    hold();
    pinned = true;
    if (id === "Clear checked") return void check(new Set());
    if (id === "Stage checked" || id === "Unstage checked") return void run(stage(), true);
    if (id === "Discard…") return void run("Discard lines");
    if (id === "Copy patch" || id === "Copy text") return void run(id);
    const r = item.rows.find((r) => r.side === (id === "Select additions" ? "new" : "old"));
    if (r) selectSide(r);
  }
  const position = computed(() => {
    const item = target();
    return item ? toolbarTop(visible(), anchor(item), size().height) : null;
  });
  function Floating() {
    return (
      <>
        <If when={writable()}>
          <Each of={visible()}>
            {(row) => (
              <Checkbox
                checked={checked().has(row().index)}
                accessibilityLabel={"Select change " + (row().index + 1)}
                class="absolute items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10"
                tooltip={<Hint label="Select change" />}
                style={{ left: 0, top: Math.max(0, row().top), width: 22, height: 20 }}
                onChange={() => {
                  const h = hunks()[row().index];
                  if (h) toggle(h);
                }}
                indicatorClass="items-center justify-center"
                indicatorStyle={boxStyle(checked().has(row().index))}
                indicator={<Mark state={checked().has(row().index)} />}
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
            class="absolute flex-row items-center px-1"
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
              height: barHeight,
              borderRadius: 8,
              backgroundColor: colors().canvas,
              borderColor: colors().line,
              borderWidth: 1,
            }}
          >
            <If when={confirm()}>
              <Button
                small
                label="Confirm discard"
                icon="RotateCcwClock"
                disabled={busy()}
                action={() => void run("Discard lines")}
              />
            </If>
            <If when={!confirm()}>
              <If when={writable()}>
                <Button
                  small
                  label={index() ? "Unstage" : "Stage"}
                  icon={index() ? "Minus" : "Plus"}
                  disabled={busy()}
                  action={() => void run(stage())}
                />
                <If when={!index() && !narrow()}>
                  <Button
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
                tooltip={<Hint label="More" />}
              >
                <Icon name="Ellipsis" size={14} color={colors().ink} />
                <If when={!narrow()}>
                  <Label text={t("More")} size="meta" />
                </If>
              </MenuButton>
            </If>
            <Button compact small label="Clear selection" icon="X" action={clear} />
          </View>
        )}
      </If>
    );
  }
  return {
    attach,
    reset,
    line,
    Floating,
    HeaderActions,
    rail: () => regular() && (index() || w.active()?.source === "work"),
    bounds,
    size,
    scroll,
    hover,
    leave,
    clear,
  };
}
