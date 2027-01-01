import { MenuButton } from "nsh/base";
import { Icon } from "./Icon";
import { Hint, Label } from "./Controls";
import { Spinner } from "./Spinner";
import { View } from "nsh";
import { colors, layout } from "../design/theme";
import { t } from "../settings/i18n";
export type CommitOptions = {
  disabled: boolean;
  canForce: boolean;
  commitPush: () => void;
  push: (force: boolean) => void;
};

export function CommitBar(p: {
  options?: CommitOptions;
  amend: boolean;
  loading?: boolean;
  disabled: boolean;
  reason?: string;
  submit: () => void;
}) {
  return (
    <View class="flex-row overflow-hidden" style={{ borderRadius: layout.radius }}>
      <View
        role="button"
        accessibilityState={{ busy: !!p.loading, disabled: p.disabled }}
        disabled={p.disabled}
        tooltip={p.disabled && p.reason ? <Hint literal label={p.reason} /> : undefined}
        accessibilityLabel={p.amend ? "Amend commit" : "Commit changes"}
        class="flex-1 flex-row gap-1 items-center justify-center hover:opacity-90 active:opacity-70"
        style={{
          height: layout.button,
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
      <If when={!p.amend ? p.options : undefined}>
        {(options) => (
          <MenuButton
            accessibilityLabel="Commit options"
            tooltip={<Hint label="Commit options" />}
            class="items-center justify-center hover:opacity-90 active:opacity-70"
            style={{
              height: layout.button,
              width: layout.button,
              borderLeftWidth: 1,
              borderLeftColor: colors().contrast,
              backgroundColor: colors().accent,
              opacity: options().disabled ? 0.48 : 1,
            }}
            disabled={options().disabled}
            items={[
              ...(!p.disabled ? [{ id: "commit", label: t("Commit and Push") }] : []),
              { id: "push", label: t("Push") },
              { id: "force", label: t("Force push with lease…"), disabled: !options().canForce },
            ]}
            onSelect={({ id }) => {
              if (options().disabled) return;
              if (id === "commit" && !p.disabled) options().commitPush();
              if (id === "push" || (id === "force" && options().canForce))
                options().push(id === "force");
            }}
          >
            <Icon name="ChevronDown" size={14} color={colors().contrast} />
          </MenuButton>
        )}
      </If>
    </View>
  );
}
