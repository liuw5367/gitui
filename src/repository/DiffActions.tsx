import { cleanup, signal, View } from "nsh";
import type { DiffHunk, DiffLineRange, DiffViewRef } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { useCopy } from "../ui/Copy";
import { FeedbackContext } from "../ui/Feedback";
import { ranges, selectedIds } from "../ui/diff/selection";
import { parsePatch, partial, selectedPatch, type PartialAction } from "../git/partial";
import type { Workbench } from "./workbench";

type Target = { label: string; rows: DiffLineRange[]; hunk?: number };

export function diffActions(w: Workbench) {
  const copy = useCopy(),
    notify = FeedbackContext();
  const target = signal<Target | null>(null);
  const confirm = signal(false);
  let view: DiffViewRef | undefined;
  let serial = 0;
  function select(next: Target | null) {
    serial++;
    confirm.set(false);
    target.set(next);
  }
  function reset() {
    view = undefined;
    select(null);
  }
  cleanup(reset);
  function attach(node: DiffViewRef) {
    reset();
    view = node;
  }
  function clear() {
    view?.setSelectedLines(null);
    select(null);
  }
  function line(range: DiffLineRange | null) {
    select(
      range
        ? {
            rows: [range],
            label:
              (range.side === "old" ? "Old" : "New") +
              " · " +
              (range.end - range.start + 1) +
              " selected",
          }
        : null,
    );
  }
  function hunk(h: DiffHunk) {
    view?.setSelectedLines(null);
    select({ label: "Change " + (h.index + 1), rows: ranges(h), hunk: h.index });
  }
  function selectSide(range: DiffLineRange) {
    view?.setSelectedLines(range);
    line(range);
  }
  const regular = () => !w.expandedDiff() && !w.diffOptions().ignore && w.active()?.status === "M";
  const index = () => w.active()?.source === "index";
  const writable = () => regular() && (index() || w.active()?.source === "work") && !w.pending();
  const busy = () => !!w.writing() || w.busy().includes("Changes") || w.lines();
  async function run(action: PartialAction | "Copy patch" | "Copy text") {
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
      const ids = await selectedIds(node, parsed, item.rows);
      if (serial !== token || file !== w.active() || patch !== w.preview().patch || !regular())
        return;
      if (action === "Copy patch") return await copy(selectedPatch(parsed, ids, false));
      if (!writable() || busy()) return;
      if (action === "Discard lines" && !confirm()) {
        confirm.set(true);
        return;
      }
      clear();
      await w.write(action, (git) => partial(git, file, patch, context, ids, action), true);
    } catch (error) {
      if (serial === token) notify(String(error), true);
    }
  }
  function Bar() {
    return (
      <If when={target()}>
        {(item) => (
          <View
            class="flex-row items-center gap-1 px-2"
            style={{ height: 34, backgroundColor: colors().sidebar }}
          >
            <Label
              grow
              size="meta"
              tone={confirm() ? "negative" : "accent"}
              text={confirm() ? "Discard " + item().label + "? Cannot undo." : item().label}
            />
            <If when={!confirm()}>
              <If when={item().hunk !== undefined}>
                <Each of={item().rows}>
                  {(row) => (
                    <Button
                      compact
                      label={row().side === "old" ? "Select deletions" : "Select additions"}
                      icon={row().side === "old" ? "Minus" : "Plus"}
                      action={() => selectSide(row())}
                    />
                  )}
                </Each>
              </If>
              <If when={item().hunk === undefined}>
                <Button
                  label="Copy text"
                  compact
                  icon="Copy"
                  action={() => void run("Copy text")}
                />
              </If>
              <If when={regular()}>
                <Button label="Copy patch" action={() => void run("Copy patch")} />
              </If>
              <If when={writable()}>
                <Button
                  primary
                  label={index() ? "Unstage" : "Stage"}
                  disabled={busy()}
                  action={() => void run(index() ? "Unstage lines" : "Stage lines")}
                />
              </If>
            </If>
            <If when={writable() && !index()}>
              <Button
                label={confirm() ? "Confirm discard" : "Discard…"}
                disabled={busy()}
                action={() => void run("Discard lines")}
              />
            </If>
            <Button compact label="Clear selection" icon="X" action={clear} />
          </View>
        )}
      </If>
    );
  }
  return { attach, reset, hunk, line, Bar, regular };
}
