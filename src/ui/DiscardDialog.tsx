import { colors, glyph } from "../design/theme";
import { Scroll, token, View } from "nsh";
import type { Change } from "../git/parse";
import { t } from "../settings/i18n";
import { Button, Hint, Label } from "./Controls";
import { CopyButton } from "./Copy";
import { ModalHeading, Modal, ModalFooter } from "./Dialog";
import { fileIcon, statusTone } from "./files/appearance";
import { Icon } from "./Icon";

export function DiscardDialog(p: {
  files: Change[];
  trash: boolean;
  staging: boolean;
  disabled?: boolean;
  checking?: boolean;
  error?: string;
  close: () => void;
  confirm: () => void;
}) {
  const title = () => t(p.trash ? "Move untracked files to Trash?" : "Discard selected changes?");
  const index = new Set(p.files.filter((f) => f.source === "index").map((f) => f.path));
  const staged = index.size > 0;
  const work = p.files.some((f) => f.source === "work" && !index.has(f.path));
  const both = p.files.some((f) => f.source === "work" && index.has(f.path));
  const displayPath = (f: Change) => (f.oldPath ? f.oldPath + " → " : "") + f.path;
  return (
    <Modal label={title()} width={520} close={p.close}>
      <ModalHeading icon="CircleAlert" tone="negative" text={title()} />
      <View class="shrink-0">
        <Label text={t("Files") + " · " + new Set(p.files.map((f) => f.path)).size} bold />
      </View>
      <Scroll class="shrink" style={{ minHeight: 0, marginRight: -token("dialog-padding") }}>
        <View class="gap-3" style={{ paddingRight: token("dialog-padding") }}>
          <Scroll
            class="shrink-0"
            style={{
              maxHeight: 128,
              backgroundColor: colors().sidebar,
              borderRadius: token("radius"),
            }}
          >
            <View class="py-1 pr-3" selectable>
              <Each of={p.files}>
                {(f) => (
                  <View class="flex-row items-center gap-2 px-2" style={{ height: 24 }}>
                    <Icon name={fileIcon(f())} size={glyph.file} color={colors().muted} />
                    <Label text={f().status} size="small" bold tone={statusTone(f().status)} />
                    <View class="flex-1" tooltip={<Hint literal label={displayPath(f())} />}>
                      <Label size="meta" textOverflow="ellipsis-middle" text={displayPath(f())} />
                    </View>
                    <If when={!p.trash}>
                      <Label
                        size="small"
                        tone="muted"
                        text={t(f().source === "index" ? "Staged" : "Unstaged")}
                      />
                    </If>
                    <CopyButton label="Copy path" text={f().path} tiny />
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
          <View class="gap-2">
            <If when={work}>
              <Label
                wrap
                text={t(
                  p.staging
                    ? "Unstaged files will be restored from the index."
                    : "Selected files will be restored from HEAD.",
                )}
              />
            </If>
            <If when={both}>
              <Label wrap text={t("Files selected on both sides will be restored from HEAD.")} />
            </If>
            <If when={staged}>
              <Label
                wrap
                text={t("Unselected changes will be preserved. Otherwise the operation will stop.")}
              />
            </If>
            <If when={!p.trash}>
              <Label text={t("Cannot be undone.")} tone="negative" />
            </If>
            <If when={!!p.error}>
              <Label tone="negative" wrap text={p.error ?? ""} />
            </If>
          </View>
        </View>
      </Scroll>
      <ModalFooter class="flex-row justify-end gap-2">
        <Button dialog label="Cancel" action={p.close} />
        <Button
          dialog
          primary
          tone="negative"
          dialogKey="enter"
          loading={p.checking}
          label={p.trash ? "Move to Trash" : "Discard Changes"}
          disabled={p.disabled}
          action={p.confirm}
        />
      </ModalFooter>
    </Modal>
  );
}
