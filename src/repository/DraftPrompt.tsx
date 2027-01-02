import { cleanup, signal, View } from "nsh";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { ModalFooter, ModalBody, ModalHeading, Modal } from "../ui/Dialog";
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
    <Modal
      label={t("Unsaved drafts")}
      width={480}
      testID="editor-draft-guard"
      close={() => {
        if (!busy()) p.cancel();
      }}
    >
      <ModalHeading icon="CircleAlert" text={t("Unsaved drafts")} tone="negative" />
      <ModalBody>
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
      </ModalBody>
      <ModalFooter class="flex-row items-center justify-end gap-2">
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
      </ModalFooter>
    </Modal>
  );
}
