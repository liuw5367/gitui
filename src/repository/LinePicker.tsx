import { chinese } from "../settings/i18n";
import { identity } from "../ui/files/tree";
import { shade, footer, surface } from "../ui/Dialog";
import { List, signal, View } from "nsh";
import { colors } from "../design/theme";
import { Checkbox } from "nsh/base";
import { Mark, boxStyle, selectionState } from "../ui/Check";
import { Label, Button } from "../ui/Controls";
import { changed, parsePatch, type PartialAction } from "../git/partial";
import type { Workbench } from "./workbench";

export function LinePicker(p: { w: Workbench }) {
  const w = p.w;
  const file = w.lineSelection()?.file ?? w.active()!;
  const patch = w.lineSelection()?.patch ?? w.preview().patch!;
  const context = w.diffOptions().context;
  const checked = signal(new Set<number>());
  const discard = signal(false);
  const close = () => w.lines.set(false);
  const index = file.source === "index";
  const items: { key: string; label: string; ids: number[]; title: boolean; added?: boolean }[] =
    [];
  let error = "";
  try {
    for (const [i, block] of parsePatch(patch).blocks.entries()) {
      items.push({
        key: "Block " + (i + 1),
        label: block.header,
        ids: block.lines.filter(changed).map((l) => l.id),
        title: true,
      });
      for (const line of block.lines)
        items.push({
          key: "Line " + line.id,
          label:
            String(line.before ?? "").padStart(5) +
            " " +
            String(line.after ?? "").padStart(5) +
            "  " +
            line.raw,
          title: false,
          added: line.raw[0] === "+",
          ids: changed(line) ? [line.id] : [],
        });
    }
  } catch (e) {
    error = String(e);
  }
  // 已确认的部分行仅在补丁完全相同时回显。暂存模式不沿用 Changelists 的选择。
  const prior = w.parts().get(identity(file));
  const resume = !w.lists().staging && prior?.preview === patch && prior.context === context;
  if (resume) checked.set(new Set(prior.ids));
  function toggle(ids: number[]) {
    const next = new Set(checked());
    const remove = ids.every((id) => next.has(id));
    for (const id of ids)
      if (remove) next.delete(id);
      else next.add(id);
    checked.set(next);
    discard.set(false);
  }
  function mark(ids: number[]) {
    const n = ids.filter((id) => checked().has(id)).length;
    return selectionState(n, ids.length);
  }
  function apply(action: PartialAction) {
    if (!checked().size || w.busy().includes("Changes") || w.writing()) return;
    const ids = checked();
    close();
    void w.applyPartial(file, patch, context, ids, action);
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute inset-0 p-4 gap-2 shadow-lg"
        style={{ ...surface("panel"), margin: 24 }}
      >
        <View class="flex-row items-center">
          <Label text={file.path} grow bold />
          <Label text={checked().size + " lines selected"} tone="accent" />
        </View>
        <Label
          text={
            error ||
            (discard()
              ? "Discard selected working tree edits? This cannot be undone."
              : resume
                ? chinese()
                  ? "已恢复本次提交的选行，取消全部勾选可排除此文件。"
                  : "Selection restored. Clear all lines to exclude this file."
                : "Select a block or individual additions and deletions.")
          }
          tone={error || discard() ? "negative" : "muted"}
          size="meta"
        />
        <List class="flex-1" each={items} estimatedItemSize={24} keyExtractor={(r) => r.key}>
          {(r) => (
            <Checkbox
              checked={mark(r().ids) === true}
              indeterminate={mark(r().ids) === "mixed"}
              disabled={!r().ids.length}
              indicatorClass="items-center justify-center"
              indicatorStyle={r().ids.length ? boxStyle(mark(r().ids)) : { width: 14 }}
              indicator={<Mark state={mark(r().ids)} />}
              accessibilityLabel={r().key}
              class="flex-row items-center px-2 gap-2"
              style={{
                height: 24,
                backgroundColor: r().title
                  ? colors().chip
                  : r().ids.length
                    ? r().added
                      ? colors().addition
                      : colors().removal
                    : undefined,
              }}
              onChange={() => {
                if (r().ids.length) toggle(r().ids);
              }}
            >
              <Label mono size="meta" text={r().label} grow tone={r().title ? "accent" : "ink"} />
            </Checkbox>
          )}
        </List>
        <View class="flex-row items-center justify-end gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <If when={!w.lists().staging && !discard()}>
            <Button
              dialog
              label={resume && !checked().size ? "Exclude" : "Include"}
              disabled={
                (!resume && !checked().size) ||
                !!error ||
                !!w.writing() ||
                w.busy().includes("Changes")
              }
              action={() => {
                if (resume && w.parts().get(identity(file)) !== prior) return close();
                if (!checked().size) {
                  w.setPart(identity(file));
                  return close();
                }
                w.setPart(identity(file), {
                  preview: patch,
                  context,
                  ids: checked(),
                  total: items.filter((i) => !i.title && i.ids.length).length,
                });
                close();
              }}
            />
          </If>
          <If when={!index}>
            <Button
              dialog
              label={discard() ? "Confirm discard" : "Discard lines"}
              disabled={!checked().size || !!error}
              action={() => (discard() ? apply("Discard lines") : discard.set(true))}
            />
          </If>
          <If when={w.lists().staging}>
            <Button
              dialog
              label={index ? "Unstage lines" : "Stage lines"}
              primary
              dialogKey="enter"
              disabled={!checked().size || !!error}
              action={() => apply(index ? "Unstage lines" : "Stage lines")}
            />
          </If>
        </View>
      </View>
    </>
  );
}
