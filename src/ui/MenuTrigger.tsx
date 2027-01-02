import { MenuButton, type MenuButtonProps } from "nsh/base";
import { colors, focusRing, glyph, layout, type Tone } from "../design/theme";
import { Hint, Label, iconButtonClass } from "./Controls";
import { Icon, type IconName } from "./Icon";
import { enabledMenuAction } from "./menu";

// 只统一触发器。原生菜单仍负责键盘、分组、勾选和命令分发。
export function MenuTrigger(
  p: Pick<MenuButtonProps, "items" | "onSelect" | "disabled"> & {
    accessibilityLabel: string;
    hint?: string;
    icon?: IconName;
    text?: string;
    tone?: Tone;
    small?: boolean;
    height?: number;
  },
) {
  const size = () => (p.small ? 22 : layout.button);
  return (
    <MenuButton
      accessibilityLabel={p.accessibilityLabel}
      items={p.items}
      disabled={p.disabled}
      onSelect={(event) => {
        if (!p.disabled && enabledMenuAction(p.items, event.id)) p.onSelect?.(event);
      }}
      tooltip={p.hint || !p.text ? <Hint label={p.hint ?? p.accessibilityLabel} /> : undefined}
      class={iconButtonClass + " gap-1"}
      focusVisibleStyle={focusRing()}
      style={{
        height: p.height ?? size(),
        width: p.text ? undefined : size(),
        paddingHorizontal: p.text ? 5 : 0,
        borderRadius: layout.radius,
        opacity: p.disabled ? 0.48 : 1,
      }}
    >
      <If when={p.icon}>
        {(icon) => (
          <Icon name={icon()} size={p.small ? 12 : glyph.small} color={colors()[p.tone ?? "ink"]} />
        )}
      </If>
      <If when={p.text}>
        {(text) => <Label text={text()} tone={p.tone} size={p.small ? "small" : "body"} />}
      </If>
      <If when={!p.icon}>
        <Icon name="ChevronDown" size={11} color={colors().muted} />
      </If>
    </MenuButton>
  );
}
