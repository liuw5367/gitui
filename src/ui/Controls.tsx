import type { JSX } from "nsh/types";
import { monoFamily } from "../platform";
import {
  Button as ActionButton,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  ThemeScope,
  Tabs,
  TabsList,
  TabsTrigger,
} from "nsh-ui";
import { Spinner } from "./Spinner";
import { uiFamily } from "../design/appearance";
import { t } from "../settings/i18n";
import { effect, keymap, reduceMotion, signal, Text, token, View } from "nsh";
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
    <View selectable class="flex-row items-center gap-2 py-2">
      <If when={p.loading}>
        <Spinner size={glyph.small} tone="muted" />
      </If>
      <If when={!!failure()}>
        <Icon name="CircleAlert" size={glyph.small} color={colors().negative} />
      </If>
      <View class="flex-1">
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
    </View>
  );
}

// flex-1 负责在横向容器里撑满宽度；高度锁定为搜索框尺寸，避免在纵向容器中被拉高。
export function FilterField(p: {
  children?: JSX.Element;
  width?: number;
  height?: number;
  iconSize?: number;
}) {
  const focused = signal(false);
  return (
    <View
      class="flex-row items-center gap-1 px-1.5 rounded-md"
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
      style={{
        flex: p.width ? 0 : 1,
        width: p.width,
        height: p.height ?? layout.search,
        maxHeight: p.height ?? layout.search,
        backgroundColor: colors().canvas,
        borderWidth: 1,
        borderColor: focused() ? colors().focusRing : colors().line,
      }}
    >
      <Icon name="Search" size={p.iconSize ?? glyph.small} color={colors().muted} />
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
    backgroundColor: "transparent",
    borderWidth: 0,
    outlineWidth: 0,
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
    <Tooltip>{(p.literal ? p.label : t(p.label)) + (p.shortcut ? "  " + p.shortcut : "")}</Tooltip>
  );
}

// 原生菜单和需要处理右键的图标操作共用按钮主题的悬停反馈。
export const iconHoverClass =
  "hover:bg-button-ghost-hover active:bg-button-ghost-hover active:opacity-75";
export const iconButtonClass =
  "flex-row items-center justify-center rounded-(--button-radius) " + iconHoverClass;
export const iconButtonStyle = () => ({
  width: layout.button,
  height: layout.button,
});

export function Button(p: {
  label: string;
  testID?: string;
  icon?: IconName;
  iconSize?: number;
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

type SegmentsProps = {
  label: string;
  options: string[];
  value: string;
  change: (v: string) => void;
  disabled?: string;
  inactive?: boolean;
  spacing?: number;
  icons?: Record<string, IconName>;
  iconsOnly?: boolean;
  hideIcons?: boolean;
  shortcuts?: Record<string, string>;
  badge?: { item: string; text: string; hint: string; warning: boolean };
};

// 单选项使用中性底轨，选中项以卡片表面和细边框区分。
export function segmentTokens() {
  return {
    "toggle-outline-border": "transparent",
    "toggle-pressed": token("card"),
    "toggle-pressed-border": token("border"),
    "toggle-pressed-foreground": token("foreground"),
  };
}

export function Segments(p: SegmentsProps) {
  return (
    <ThemeScope class="w-full" tokens={segmentTokens()}>
      <View
        style={{
          backgroundColor: token("muted"),
          borderColor: token("border"),
          borderWidth: 1,
          borderRadius: token("radius"),
          padding: token("tabs-list-padding"),
        }}
      >
        <SegmentGroup {...p} spacing={0.5} />
      </View>
    </ThemeScope>
  );
}

// 页面切换使用 Tabs，保留窄侧栏的图标、提示和计数。
export function NavigationTabs(p: SegmentsProps) {
  return (
    <Tabs
      value={p.value}
      class="w-full"
      onChange={({ value }) => {
        if (!p.inactive && value !== p.disabled && value !== p.value && p.options.includes(value))
          p.change(value);
      }}
    >
      <TabsList variant="line" size="sm" accessibilityLabel={p.label} class="w-full">
        <Each of={p.options}>
          {(item) => (
            <TabsTrigger
              value={item()}
              accessibilityLabel={item()}
              disabled={p.inactive || item() === p.disabled}
              class="flex-1"
              tooltip={<Hint label={item()} shortcut={p.shortcuts?.[item()]} />}
            >
              <If when={!p.hideIcons ? p.icons?.[item()] : undefined}>
                {(icon) => (
                  <Icon
                    name={icon()}
                    size={glyph.small}
                    color={colors()[item() === p.value ? "accent" : "muted"]}
                  />
                )}
              </If>
              <If when={!p.iconsOnly}>{t(item())}</If>
              <If when={item() === p.badge?.item}>
                <View testID="segment-count" class="px-1 rounded-md bg-muted">
                  <Text
                    class={p.badge?.warning ? "text-destructive" : "text-muted-foreground"}
                    style={{ fontSize: type.meta }}
                  >
                    {p.badge?.text ?? ""}
                  </Text>
                </View>
              </If>
            </TabsTrigger>
          )}
        </Each>
      </TabsList>
    </Tabs>
  );
}

// Gallery 也使用同一组控件，便于对照官方样式和局部主题。
export function SegmentGroup(p: SegmentsProps) {
  return (
    <ToggleGroup
      accessibilityLabel={p.label}
      role="radiogroup"
      variant="outline"
      size="xs"
      spacing={p.spacing}
      class="w-full"
      value={[p.value]}
      disabled={p.inactive}
      onChange={({ value }) => {
        const next = value[0];
        if (next && !p.inactive && next !== p.disabled && next !== p.value) p.change(next);
      }}
    >
      <Each of={p.options}>
        {(item) => (
          <ToggleGroupItem
            value={item()}
            accessibilityLabel={item()}
            disabled={item() === p.disabled}
            class={item() === p.badge?.item ? "flex-[1.25]" : "flex-1"}
            tooltip={
              p.iconsOnly ? (
                <Hint label={item()} shortcut={p.shortcuts?.[item()]} />
              ) : item() === p.badge?.item ? (
                <Hint label={p.badge?.hint ?? ""} shortcut={p.shortcuts?.[item()]} />
              ) : p.shortcuts?.[item()] ? (
                <Hint label={item()} shortcut={p.shortcuts[item()]} />
              ) : undefined
            }
          >
            <If when={p.hideIcons ? undefined : p.icons?.[item()]}>
              {(icon) => (
                <Icon
                  name={icon()}
                  size={glyph.small}
                  color={colors()[item() === p.value ? "accent" : "muted"]}
                />
              )}
            </If>
            <If when={!p.iconsOnly}>{t(item())}</If>
            <If when={item() === p.badge?.item}>
              <View testID="segment-count" class="px-1 rounded-md bg-muted">
                <Text
                  class={p.badge?.warning ? "text-destructive" : "text-muted-foreground"}
                  style={{ fontSize: type.meta }}
                >
                  {p.badge?.text ?? ""}
                </Text>
              </View>
            </If>
          </ToggleGroupItem>
        )}
      </Each>
    </ToggleGroup>
  );
}
