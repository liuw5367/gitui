import { colors } from "../design/theme";
import { Scroll, View } from "nsh";
import type { Change } from "../git/parse";
import { t } from "../settings/i18n";
import { Button, Label } from "./Controls";
import { CopyButton } from "./Copy";
import { Heading, Modal, footer } from "./Dialog";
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
  return (
    <Modal label={title()} width={520} close={p.close}>
      <Heading icon="CircleAlert" tone="negative" text={title()} />
      <Label text={t("Files") + " · " + new Set(p.files.map((f) => f.path)).size} bold />
      <Scroll class="shrink" style={{ height: Math.min(220, p.files.length * 48 + 12) }}>
        <View class="gap-2 pr-4" selectable>
          <Each of={p.files}>
            {(f) => (
              <View class="flex-row items-center gap-2">
                <Icon name={fileIcon(f())} color={colors().muted} />
                <Label text={f().status} tone={statusTone(f().status)} />
                <View class="flex-1">
                  <Label wrap text={(f().oldPath ? f().oldPath + " → " : "") + f().path} />
                </View>
                <If when={!p.trash}>
                  <Label
                    size="meta"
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
      <View class="flex-row justify-end gap-2" style={footer()}>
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
      </View>
    </Modal>
  );
}
