import { View } from "nsh";
import { colors, layout } from "../design/theme";
import { t } from "../settings/i18n";
import { Label } from "./Controls";

export function CommitBar(p: { amend: boolean; disabled: boolean; submit: () => void }) {
  return (
    <View
      role="button"
      disabled={p.disabled}
      accessibilityLabel={p.amend ? "Amend commit" : "Commit checked"}
      class="items-center justify-center hover:opacity-90 active:opacity-70"
      style={{
        height: layout.button,
        borderRadius: layout.radius,
        backgroundColor: colors().accent,
        opacity: p.disabled ? 0.48 : 1,
      }}
      onPress={p.submit}
    >
      <Label bold tone="contrast" text={t(p.amend ? "Amend commit" : "Commit")} />
    </View>
  );
}
