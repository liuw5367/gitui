import { View } from "nsh";
import { Label, Hint } from "./Controls";
import { ChangeStats } from "./files/ChangeStats";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import type { Change } from "../git/parse";
export function PreviewRow(p: {
  file: Change;
  kind?: string;
  included: boolean;
  current: boolean;
  disabled?: boolean;
  open: () => void;
}) {
  const file = () => p.file;
  const path = () => file().path;
  const kind = () => p.kind;
  const description = () =>
    p.included
      ? kind()
        ? t(kind()!)
        : t("Included")
      : (file().source === "index" ? t("Staged") : t("Unstaged")) + " · " + t("Excluded");
  return (
    <View
      role="button"
      accessibilityLabel={(p.included ? "Preview " : "Excluded ") + path()}
      disabled={p.disabled}
      tooltip={<Hint label={p.included ? path() : t("Show in Changes") + " · " + path()} />}
      class="px-2 justify-center rounded-md"
      style={{
        height: 42,
        backgroundColor: p.current ? colors().selected : undefined,
      }}
      onPress={p.open}
    >
      <Label
        text={file().oldPath ? file().oldPath + " → " + path() : path()}
        size="meta"
        tone={p.included ? "ink" : "muted"}
      />
      <View class="flex-row gap-1 items-center">
        <Label grow text={description()} size="small" tone={p.included ? "accent" : "muted"} />
        <ChangeStats added={file().added} deleted={file().deleted} />
      </View>
    </View>
  );
}
