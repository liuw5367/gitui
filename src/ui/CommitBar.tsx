import { View } from "nsh";
import { MenuButton } from "nsh/base";
import { colors, layout } from "../design/theme";
import { t } from "../settings/i18n";
import { Hint, Label } from "./Controls";
import { Icon } from "./Icon";

export function CommitBar(p: {
  amend: boolean;
  disabled: boolean;
  submit: (push: boolean) => void;
}) {
  return (
    <View
      class="flex-row items-center overflow-hidden"
      style={{
        height: layout.button,
        borderRadius: layout.radius,
        backgroundColor: colors().accent,
        opacity: p.disabled ? 0.48 : 1,
      }}
    >
      <View
        role="button"
        disabled={p.disabled}
        accessibilityLabel={p.amend ? "Amend commit" : "Commit checked"}
        class="flex-1 items-center justify-center hover:bg-black/10 active:opacity-70"
        style={{ height: layout.button }}
        onPress={() => p.submit(false)}
      >
        <Label bold tone="contrast" text={t(p.amend ? "Amend commit" : "Commit")} />
      </View>
      <If when={!p.amend}>
        <View
          style={{
            width: 1,
            height: layout.button - 10,
            backgroundColor: colors().contrast,
            opacity: 0.45,
          }}
        />
        <MenuButton
          accessibilityLabel="Commit actions"
          tooltip={<Hint label="Commit & Push" />}
          disabled={p.disabled}
          items={[{ id: "push", label: t("Commit & Push") }]}
          onSelect={(e) => {
            if (e.id === "push" && !p.amend && !p.disabled) p.submit(true);
          }}
          class="items-center justify-center hover:bg-black/10"
          style={{ width: 36, height: layout.button }}
        >
          <Icon name="ChevronDown" size={14} color={colors().contrast} />
        </MenuButton>
      </If>
    </View>
  );
}
