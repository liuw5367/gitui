import { MenuButton, type MenuButtonItem, type MenuButtonProps } from "nsh/base";
import { View } from "nsh";
import { AppText } from "./Text";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";

export interface AppMenuProps {
  items: MenuButtonItem[];
  onSelect: (id: string) => void;
  accessibilityLabel: string;
  children?: import("nsh").JSX.Element;
}

/** Menu contents and keyboard behavior stay with the platform native menu. */
export function AppMenu(props: AppMenuProps) {
  return <MenuButton items={props.items} onSelect={(event) => props.onSelect(event.id)} accessibilityLabel={props.accessibilityLabel}>{props.children ?? <AppText>•••</AppText>}</MenuButton>;
}

export interface MenuActionButtonProps extends Omit<MenuButtonProps, "items" | "onSelect"> {
  items: MenuButtonItem[];
  onSelect: (id: string) => void;
}

export function MenuActionButton(props: MenuActionButtonProps) {
  const items = props.items;
  const onSelect = props.onSelect;
  return (
    <MenuButton
      items={items}
      onSelect={(event) => onSelect(event.id)}
      accessibilityLabel={props.accessibilityLabel}
      class={`flex-row items-center justify-center gap-2 rounded-md border px-3 ${props.class ?? ""}`}
      style={[{ height: metrics.buttonHeight, backgroundColor: color("btn"), color: color("text"), borderColor: color("btn-border") }, props.style]}
      hoverStyle={{ backgroundColor: color("hover") }}
      disabled={props.disabled}
    >
      <View class="flex-row items-center gap-2">{props.children ?? <AppText>•••</AppText>}</View>
    </MenuButton>
  );
}
