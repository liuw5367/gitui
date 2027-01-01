import type { JSX } from "nsh/types";
import { monoFamily } from "../platform";
import { Button as ActionButton, Tooltip } from "nsh-ui";
import { Tabs, Tab } from "nsh/base";
import { Spinner } from "./Spinner";
import { uiFamily } from "../design/appearance";
import { t } from "../settings/i18n";
import { effect, keymap, reduceMotion, Text, View } from "nsh";
import { colors, glyph, layout, type, type Tone } from "../design/theme";
import { Icon, type IconName } from "./Icon";

export function Label(p: {
  text: string;
  tone?: Tone;
  size?: keyof typeof type;
  bold?: boolean;
  mono?: boolean;
  grow?: boolean;
  wrap?: boolean;
  textOverflow?: "ellipsis" | "ellipsis-start" | "ellipsis-middle";
}) {
  return (
    <Text
      style={{
        color: colors()[p.tone ?? "ink"],
        fontSize: type[p.size ?? "body"],
        fontFamily: p.mono ? monoFamily : uiFamily(),
        fontWeight: p.bold ? 600 : 400,
        flex: p.grow ? 1 : undefined,
        alignSelf: p.wrap ? "stretch" : undefined,
        flexShrink: p.wrap ? 0 : 1,
        numberOfLines: p.wrap ? undefined : 1,
        textOverflow: p.wrap ? undefined : (p.textOverflow ?? "ellipsis"),
      }}
    >
      {p.text}
    </Text>
  );
}

// 过滤不应掩盖读取失败。原始错误可选择复制，不按界面词条翻译。
export function ListStatus(p: {
  error?: string;
  loading?: boolean;
  empty: string;
  filtered?: boolean;
  noMatch?: string;
}) {
  const failure = () => !p.loading && p.error;
  return (
    <View selectable>
      <Label
        wrap={!!failure()}
        tone={failure() ? "negative" : "muted"}
        text={
          p.loading
            ? t("Loading…")
            : p.error || (p.filtered ? t(p.noMatch ?? "No results") : t(p.empty))
        }
      />
    </View>
  );
}

// flex-1 负责在横向容器里撑满宽度；高度锁定为搜索框尺寸，避免在纵向容器中被拉高。
export function FilterField(p: { children?: JSX.Element }) {
  return (
    <View
      class="flex-row flex-1 items-center gap-1 px-1.5 rounded-md"
      style={{
        height: layout.search,
        maxHeight: layout.search,
        backgroundColor: colors().canvas,
      }}
    >
      <Icon name="Search" size={glyph.small} color={colors().muted} />
      {p.children}
    </View>
  );
}

// 保留原生 Input 的焦点、编辑和提交行为，外层负责分配宽度。
export function searchStyle(width?: number) {
  return {
    width,
    height: layout.search,
    fontFamily: uiFamily(),
    fontSize: type.meta,
    color: colors().ink,
    paddingHorizontal: 4,
  };
}

export function fieldStyle(surface: "sidebar" | "canvas" = "sidebar") {
  return {
    height: layout.field,
    fontFamily: uiFamily(),
    fontSize: type.body,
    color: colors().ink,
    paddingHorizontal: 8,
    backgroundColor: colors()[surface],
    borderRadius: layout.radius,
  };
}

// 路径、引用和提交信息按原文换行，避免与界面翻译键重名。
export function Hint(p: { label: string; shortcut?: string; literal?: boolean }) {
  return (
    <Tooltip style={{ maxWidth: 436 }}>
      {(p.literal ? p.label : t(p.label)) + (p.shortcut ? "  " + p.shortcut : "")}
    </Tooltip>
  );
}

// 工具栏图标按钮共用相同悬停、按压反馈和紧凑尺寸，Button 与 MenuButton 不各自维护样式。
export const iconButtonClass =
  "flex-row items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 active:opacity-60";
export const iconButtonStyle = () => ({
  width: layout.button,
  height: layout.button,
  borderRadius: layout.radius,
});

export function Button(p: {
  label: string;
  testID?: string;
  icon?: IconName;
  iconSize?: number;
  labelSize?: keyof typeof type;
  compact?: boolean;
  small?: boolean;
  tiny?: boolean;
  primary?: boolean;
  selected?: boolean;
  secondary?: boolean;
  dialog?: boolean;
  dialogKey?: "enter" | "escape" | "mod+enter";
  dialogKeyDisabled?: boolean;
  tone?: "negative";
  shortcut?: string;
  disabled?: boolean;
  loading?: boolean;
  action: () => void;
}) {
  const locked = () => !!p.disabled || !!p.loading;
  const press = () => {
    if (!locked()) p.action();
  };
  // 仅弹窗显式注册。禁用时仍拦住按键，组词时交还输入法。
  if (p.dialogKey)
    effect(() => {
      if (!p.dialogKeyDisabled && p.dialogKey)
        return keymap.bind(p.dialogKey, press, { when: "always", overFocused: true });
    });
  return (
    <ActionButton
      testID={p.testID}
      variant={
        p.tone === "negative"
          ? "destructive"
          : p.primary
            ? "default"
            : p.secondary || p.dialog
              ? "outline"
              : "ghost"
      }
      size={p.tiny || p.small ? "xs" : "sm"}
      iconOnly={p.compact}
      selected={p.selected}
      loading={!!p.loading && !reduceMotion()}
      accessibilityLabel={p.label}
      tooltip={p.compact ? <Hint label={p.label} shortcut={p.shortcut} /> : undefined}
      disabled={locked()}
      accessibilityState={{ busy: !!p.loading, disabled: locked(), selected: p.selected }}
      style={p.tiny ? { width: 20, height: 20 } : p.dialog ? { minWidth: 72 } : undefined}
      labelStyle={p.labelSize ? { fontSize: type[p.labelSize] } : undefined}
      onPress={press}
    >
      <If when={p.loading && reduceMotion()}>
        <Spinner size={p.iconSize ?? glyph.small} tone={p.primary ? "contrast" : "accent"} />
      </If>
      <If when={p.loading ? undefined : p.icon}>
        {(icon) => (
          <Icon
            name={icon()}
            size={p.iconSize ?? (p.tiny ? 12 : p.compact || p.small ? glyph.small : glyph.normal)}
            color={
              colors()[
                p.primary && p.tone !== "negative"
                  ? "contrast"
                  : p.selected
                    ? "accent"
                    : (p.tone ?? "ink")
              ]
            }
          />
        )}
      </If>
      {t(p.label) + (p.loading ? "…" : "")}
    </ActionButton>
  );
}

export function Segments(p: {
  label: string;
  options: string[];
  value: string;
  change: (v: string) => void;
  disabled?: string;
  inactive?: boolean;
  shortcuts?: Record<string, string>;
  badge?: { item: string; text: string; hint: string; warning: boolean };
}) {
  return (
    <Tabs
      accessibilityLabel={p.label}
      class="flex-row p-0.5 gap-0.5"
      style={{ borderRadius: 8, backgroundColor: colors().chip }}
    >
      <Each of={p.options}>
        {(item) => (
          <Tab
            selected={p.value === item()}
            accessibilityLabel={item()}
            onPress={() => {
              if (!p.inactive && p.disabled !== item() && p.value !== item()) p.change(item());
            }}
            disabled={p.inactive || item() === p.disabled}
            class={item() === p.badge?.item ? "flex-[1.25]" : "flex-1"}
          >
            <View
              tooltip={
                p.shortcuts?.[item()] ? (
                  <Hint label={item()} shortcut={p.shortcuts[item()]} />
                ) : undefined
              }
              class="relative w-full flex-row items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 active:opacity-60"
              style={{
                height: layout.segment,
                borderRadius: layout.radius,
                opacity: item() === p.disabled ? 0.45 : 1,
                backgroundColor: p.value === item() ? colors().canvas : undefined,
              }}
            >
              <Label text={t(item())} size="meta" bold={p.value === item()} />
              <If when={item() === p.badge?.item}>
                <View
                  testID="segment-count"
                  class="ml-1 px-1 rounded-md"
                  style={{ backgroundColor: colors().chip }}
                >
                  <Label
                    text={p.badge?.text ?? ""}
                    tone={p.badge?.warning ? "negative" : "muted"}
                    size="meta"
                  />
                  <Hint label={p.badge?.hint ?? ""} />
                </View>
              </If>
            </View>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}
