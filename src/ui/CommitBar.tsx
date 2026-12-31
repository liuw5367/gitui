import { Hint } from "./Controls";
import { Spinner } from "./Spinner";
import { View } from "nsh";
import { colors, layout } from "../design/theme";
import { t } from "../settings/i18n";
import { Label } from "./Controls";

export function CommitBar(p: {
  amend: boolean;
  loading?: boolean;
  disabled: boolean;
  reason?: string;
  submit: () => void;
}) {
  return (
    <View
      role="button"
      accessibilityState={{ busy: !!p.loading, disabled: p.disabled }}
      disabled={p.disabled}
      tooltip={p.disabled && p.reason ? <Hint literal label={p.reason} /> : undefined}
      accessibilityLabel={p.amend ? "Amend commit" : "Commit changes"}
      class="flex-row gap-1 items-center justify-center hover:opacity-90 active:opacity-70"
      style={{
        height: layout.button,
        borderRadius: layout.radius,
        backgroundColor: colors().accent,
        opacity: p.disabled && !p.loading ? 0.48 : 1,
      }}
      onPress={p.submit}
    >
      <If when={p.loading}>
        <Spinner size={12} tone="contrast" />
      </If>
      <Label bold tone="contrast" text={t(p.amend ? "Amend commit" : "Commit")} />
    </View>
  );
}
