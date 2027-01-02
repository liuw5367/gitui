import { MenuButton } from "nsh/base";
import { Icon } from "./Icon";
import { Hint, Label } from "./Controls";
import { Spinner } from "./Spinner";
import { View } from "nsh";
import { colors, focusRing, layout } from "../design/theme";
import { t } from "../settings/i18n";

export type CommitOptions = {
  disabled: boolean;
  upstream: string;
  ahead: number;
  canForce: boolean;
  commitPush: (force: boolean) => void;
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
  const pushOnly = () => !p.amend && !!p.options?.ahead;
  const disabled = () => (pushOnly() ? !!p.options?.disabled : p.disabled);
  return (
    <View
      class="flex-row overflow-hidden"
      style={{
        borderRadius: layout.radius,
        backgroundColor: colors().accent,
        opacity: disabled() && !p.loading ? 0.48 : 1,
      }}
    >
      <View
        role="button"
        focusable={!disabled()}
        focusVisibleStyle={{ ...focusRing(), outlineOffset: -2, outlineColor: colors().contrast }}
        accessibilityState={{ busy: !!p.loading, disabled: disabled() }}
        disabled={disabled()}
        tooltip={
          pushOnly() ? (
            <Hint literal label={p.options!.upstream} />
          ) : p.disabled && p.reason ? (
            <Hint literal label={p.reason} />
          ) : undefined
        }
        accessibilityLabel={
          pushOnly() ? "Push commits" : p.amend ? "Amend commit" : "Commit changes"
        }
        class="flex-1 flex-row gap-1 items-center justify-center hover:opacity-90 active:opacity-70"
        style={{ height: layout.button }}
        onPress={() => {
          if (disabled()) return;
          if (pushOnly()) p.options?.push(false);
          else p.submit();
        }}
      >
        <If when={p.loading}>
          <Spinner size={12} tone="contrast" />
        </If>
        <Label
          bold
          tone="contrast"
          text={
            pushOnly()
              ? t("Push") + " " + p.options!.ahead + "↑"
              : t(p.amend ? "Amend commit" : "Commit")
          }
        />
      </View>
      <If when={!p.amend ? p.options : undefined}>
        {(options) => (
          <>
            <View style={{ width: 1, backgroundColor: colors().contrast, opacity: 0.38 }} />
            <MenuButton
              accessibilityLabel="Commit options"
              tooltip={<Hint label="Commit options" />}
              class="items-center justify-center hover:opacity-90 active:opacity-70"
              style={{
                height: layout.button,
                width: layout.button,
              }}
              disabled={disabled() || options().disabled}
              items={
                pushOnly()
                  ? [
                      {
                        id: "force",
                        label: t("Force push with lease…"),
                        disabled: !options().canForce,
                      },
                    ]
                  : [
                      { id: "commit", label: t("Commit and Push") },
                      {
                        id: "commitForce",
                        label: t("Commit and Force Push"),
                        disabled: !options().canForce,
                      },
                    ]
              }
              onSelect={({ id }) => {
                if (disabled() || options().disabled) return;
                if (pushOnly()) {
                  if (id === "force" && options().canForce) options().push(true);
                } else if (id === "commit" || (id === "commitForce" && options().canForce)) {
                  options().commitPush(id === "commitForce");
                }
              }}
            >
              <Icon name="ChevronDown" size={14} color={colors().contrast} />
            </MenuButton>
          </>
        )}
      </If>
    </View>
  );
}
