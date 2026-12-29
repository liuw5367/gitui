import { cleanup, keymap, signal, View } from "nsh";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { footer, Heading, shade, surface } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { saveDraftFiles } from "./draftGuard";
import type { Workbench } from "./workbench";

// 关闭标签或工作区编辑页前确认未保存草稿。只处理当前请求涉及的路径，
// 保存失败时保留草稿与本窗，由用户决定重试或取消。
export function DraftPrompt(p: {
  w: Workbench;
  paths: string[];
  message: string;
  proceed: () => void;
  cancel: () => void;
}) {
  const busy = signal(false),
    error = signal("");
  let alive = true;
  cleanup(
    keymap.bind("escape", () => {
      if (!busy()) p.cancel();
    }),
  );
  cleanup(() => {
    alive = false;
  });
  async function save() {
    if (busy() || p.w.writing()) return;
    busy.set(true);
    error.set("");
    try {
      await saveDraftFiles(p.w, p.paths);
      if (!alive) return;
      p.proceed();
    } catch (e) {
      if (alive) error.set(String(e));
    } finally {
      if (alive) busy.set(false);
    }
  }
  function discard() {
    if (busy() || p.w.writing()) return;
    for (const path of p.paths) p.w.fileDrafts.delete(path);
    p.proceed();
  }
  return (
    <>
      <View
        class="absolute inset-0"
        style={shade()}
        onPress={() => {
          if (!busy()) p.cancel();
        }}
      />
      <View
        testID="editor-draft-guard"
        class="absolute self-center gap-3 shadow-lg shrink"
        style={{ ...surface(), width: 480, maxHeight: "78%" }}
      >
        <Heading icon="CircleAlert" text={t("Unsaved drafts")} tone="negative" />
        <Label text={t(p.message)} tone="muted" />
        <View class="gap-1.5">
          <Each of={p.paths}>
            {(path) => (
              <View class="flex-row items-center gap-2">
                <Icon name="File" size={13} color={colors().modified} />
                <Label text={path()} size="meta" grow />
              </View>
            )}
          </Each>
        </View>
        <If when={error()}>
          <Label text={error()} tone="negative" size="meta" />
        </If>
        <View class="flex-row items-center justify-end gap-2" style={footer()}>
          <Button dialog label="Cancel" disabled={busy()} action={p.cancel} />
          <Button dialog label="Discard changes" disabled={busy()} action={discard} />
          <Button
            dialog
            primary
            dialogKey="enter"
            label="Save all"
            disabled={busy() || !!p.w.writing()}
            action={() => void save()}
          />
        </View>
      </View>
    </>
  );
}
