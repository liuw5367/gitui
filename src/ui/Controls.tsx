import type { JSX } from "nsh/types";
import { monoFamily } from "../platform";
import { Spinner } from "./Spinner";
import { Select, Tooltip, type SelectItem } from "nsh/base";
import { uiFamily } from "../design/appearance";
import { t } from "../settings/i18n";
import { effect, keymap, Text, View } from "nsh";
import { colors, focusRing, glyph, layout, type, type Tone } from "../design/theme";
import { Icon, type IconName } from "./Icon";
import { Tabs } from "./Tabs";

export function Label(p: {
  text: string;
  tone?: Tone;
  size?: keyof typeof type;
  bold?: boolean;
  mono?: boolean;
  grow?: boolean;
  wrap?: boolean;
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
        textOverflow: p.wrap ? undefined : "ellipsis",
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

export function FilterField(p: { children?: JSX.Element }) {
  return (
    <View
      class="flex-row flex-1 items-center gap-1 px-1.5 rounded-md"
      style={{ backgroundColor: colors().canvas }}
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
    <Tooltip>
      <View
        class="px-2 py-1 rounded-md"
        style={{ backgroundColor: colors().toolbar, borderWidth: 1, borderColor: colors().line }}
      >
        <Text
          style={{
            maxWidth: 420,
            fontSize: type.meta,
            fontFamily: uiFamily(),
            color: colors().ink,
            numberOfLines: p.literal ? 6 : 1,
            textOverflow: "ellipsis",
          }}
        >
          {(p.literal ? p.label : t(p.label)) + (p.shortcut ? "  " + p.shortcut : "")}
        </Text>
      </View>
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
    <View
      testID={p.testID}
      role="button"
      focusVisibleStyle={focusRing()}
      accessibilityLabel={p.label}
      tooltip={p.compact ? <Hint label={p.label} shortcut={p.shortcut} /> : undefined}
      disabled={locked()}
      accessibilityState={{ busy: !!p.loading, disabled: locked(), selected: p.selected }}
      class="flex-row items-center justify-center gap-1.5"
      style={{
        height: p.dialog
          ? layout.button - 2
          : p.tiny
            ? 20
            : p.small
              ? layout.search
              : layout.button,
        minWidth: p.dialog ? 72 : undefined,
        width: p.tiny ? 20 : p.compact ? layout.button : undefined,
        paddingHorizontal: p.compact || p.tiny ? 0 : p.dialog ? 12 : 8,
        borderRadius: layout.radius,
        opacity: !p.loading && locked() ? 0.48 : 1,
        borderWidth: p.secondary ? 1 : undefined,
        borderColor: p.secondary ? colors().line : undefined,
        backgroundColor:
          p.primary && p.tone === "negative"
            ? colors().negative
            : p.primary
              ? colors().accent
              : p.tone === "negative"
                ? colors().removal
                : p.selected
                  ? colors().selected
                  : p.secondary
                    ? colors().canvas
                    : p.dialog
                      ? colors().chip
                      : undefined,
      }}
      hoverStyle={
        locked()
          ? undefined
          : p.primary && p.tone === "negative"
            ? { opacity: 0.8 }
            : p.primary
              ? { backgroundColor: colors().accentHover }
              : p.selected
                ? { backgroundColor: colors().selectedHover }
                : p.tone === "negative"
                  ? { opacity: 0.8 }
                  : {
                      backgroundColor: p.dialog
                        ? colors().line
                        : p.secondary
                          ? colors().sidebar
                          : colors().chip,
                    }
      }
      activeStyle={locked() ? undefined : { opacity: 0.65 }}
      onPress={press}
    >
      <If when={p.loading}>
        <Spinner size={p.iconSize ?? glyph.small} tone={p.primary ? "contrast" : "accent"} />
      </If>
      <If when={p.loading ? undefined : p.icon}>
        {(icon) => (
          <Icon
            name={icon()}
            size={p.iconSize ?? (p.tiny ? 12 : p.compact || p.small ? glyph.small : glyph.normal)}
            color={colors()[p.primary ? "contrast" : p.selected ? "accent" : (p.tone ?? "ink")]}
          />
        )}
      </If>
      <If when={!p.compact}>
        <Label
          text={t(p.label) + (p.loading ? "…" : "")}
          size={p.labelSize ?? (p.small ? "meta" : undefined)}
          bold={p.primary}
          tone={p.primary ? "contrast" : p.selected ? "accent" : (p.tone ?? "ink")}
        />
      </If>
    </View>
  );
}

const selectTriggerClass =
  "flex-row items-center justify-between gap-2 hover:bg-black/5 dark:hover:bg-white/10 focus:bg-black/5 dark:focus:bg-white/10 active:opacity-60";

function selectTriggerStyle(width?: number, compact?: boolean) {
  return {
    width,
    height: compact ? layout.search : layout.field,
    paddingHorizontal: 8,
    borderRadius: layout.radius,
    borderWidth: 1,
    borderColor: colors().line,
    backgroundColor: colors().canvas,
  };
}

function SelectEmpty(p: { text: string }) {
  return (
    <View class="items-center justify-center" style={{ height: 84, paddingHorizontal: 12 }}>
      <Label text={p.text} size="meta" tone="muted" />
    </View>
  );
}

export function SelectControl(p: {
  label: string;
  value: string;
  items: SelectItem[];
  width?: number;
  popupWidth?: number;
  searchable?: boolean;
  compact?: boolean;
  disabled?: boolean;
  placeholder?: string;
  tone?: Tone;
  searchPlaceholder?: string;
  searchAccessibilityLabel?: string;
  emptyText?: string;
  change: (value: string) => void;
}) {
  const title = () =>
    p.items.find((item) => item.value === p.value)?.title ?? (p.value || p.placeholder || "");
  return (
    <Select
      accessibilityLabel={p.label}
      items={p.items}
      value={p.value}
      disabled={p.disabled}
      focusVisibleStyle={focusRing()}
      cover={false}
      searchable={p.searchable}
      searchPlaceholder={p.searchPlaceholder}
      searchAccessibilityLabel={p.searchAccessibilityLabel}
      searchClass="rounded-md mb-1"
      searchStyle={{
        ...fieldStyle(),
        borderWidth: 1,
        borderColor: colors().line,
        placeholderColor: colors().muted,
      }}
      empty={<SelectEmpty text={p.emptyText ?? t("No matching options")} />}
      onChange={(e) => {
        if (e.value !== null) p.change(e.value);
      }}
      trigger={
        <View
          class={selectTriggerClass}
          style={{ ...selectTriggerStyle(p.width, p.compact), opacity: p.disabled ? 0.48 : 1 }}
          hoverStyle={p.disabled ? undefined : { borderColor: colors().accent }}
        >
          <Label text={title()} grow tone={p.tone} size={p.compact ? "meta" : "body"} />
          <Icon name="ChevronDown" size={14} color={colors().muted} />
        </View>
      }
      popupStyle={{
        width: p.popupWidth,
        padding: 6,
        backgroundColor: colors().canvas,
        borderWidth: 1,
        borderColor: colors().line,
        borderRadius: 10,
      }}
      listClass="gap-0.5"
      listStyle={{ maxHeight: p.searchable ? 222 : 178 }}
      itemClass={
        "flex-row items-center h-7 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10 focus:bg-black/5 dark:focus:bg-white/10 selected:bg-[" +
        colors().selected +
        "]"
      }
      itemStyle={{ color: colors().ink, fontSize: type.body, fontFamily: uiFamily() }}
    />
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
  close?: { item: string; label: string; action: () => void };
}) {
  return (
    <Tabs.Root
      accessibilityLabel={p.label}
      value={p.value}
      onValueChange={(v) => {
        if (!p.inactive && v && v !== p.disabled) p.change(v);
      }}
    >
      <Tabs.List
        class="flex-row p-0.5 gap-0.5"
        style={{ borderRadius: 8, backgroundColor: colors().chip }}
      >
        <Each of={p.options}>
          {(item) => (
            <Tabs.Tab
              value={item()}
              label={item()}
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
                  // 按叉号笔画的左边缘留位，让文字到两侧可见边缘的距离一致。
                  paddingRight: item() === p.close?.item ? 15 : undefined,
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
                <If when={item() === p.close?.item}>
                  <View
                    class="absolute flex-row items-center"
                    style={{ right: 2, top: 0, bottom: 0 }}
                  >
                    <Button
                      compact
                      tiny
                      icon="X"
                      label={p.close?.label ?? ""}
                      action={() => p.close?.action()}
                    />
                  </View>
                </If>
              </View>
            </Tabs.Tab>
          )}
        </Each>
      </Tabs.List>
    </Tabs.Root>
  );
}
