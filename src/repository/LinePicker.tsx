import { chinese } from "../settings/i18n";
import { identity } from "../ui/files/tree";
import { shade, surface } from "../ui/Dialog";
import { signal, View } from "nsh";
import { patchLines } from "../ui/diff/PatchLines";
import { Label, Button } from "../ui/Controls";
import { type PartialAction } from "../git/partial";
import type { Workbench } from "./workbench";

export function LinePicker(p: { w: Workbench }) {
  const w = p.w;
  const file = w.lineSelection()?.file ?? w.active()!;
  const patch = w.lineSelection()?.patch ?? w.preview().patch!;
  const context = w.diffOptions().context;
  const discard = signal(false);
  const close = () => w.lines.set(false);
  const index = file.source === "index";
  const { Lines, checked, error, ids } = patchLines(patch);
  // 已确认的部分行仅在补丁完全相同时回显。暂存模式不沿用 Changelists 的选择。
  const prior = w.parts().get(identity(file));
  const resume = !w.lists().staging && prior?.preview === patch && prior.context === context;
  if (resume) checked.set(new Set(prior.ids));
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
        <Lines wrap={w.diffOptions().wrap} onChange={() => discard.set(false)} />
        <View class="flex-row items-center justify-start gap-2">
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
                  total: ids.length,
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
