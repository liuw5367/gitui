import { Select, type SelectItem } from "nsh-ui";
import { Text } from "nsh";
import { t } from "../settings/i18n";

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
  searchPlaceholder?: string;
  emptyText?: string;
  change: (value: string) => void;
}) {
  return (
    <Select
      class={p.width === undefined ? "w-full" : undefined}
      style={p.width === undefined ? undefined : { width: p.width }}
      accessibilityLabel={t(p.label)}
      items={p.items}
      value={p.value}
      disabled={p.disabled}
      size={p.compact ? "xs" : undefined}
      placeholder={p.placeholder === undefined ? p.value : t(p.placeholder)}
      searchable={p.searchable}
      searchPlaceholder={p.searchPlaceholder === undefined ? undefined : t(p.searchPlaceholder)}
      empty={p.emptyText ? <Text>{p.emptyText}</Text> : undefined}
      contentStyle={p.popupWidth === undefined ? undefined : { width: p.popupWidth }}
      onChange={(e) => {
        const item = p.items.find((item) => item.value === e.value);
        if (!p.disabled && item && !item.disabled) p.change(item.value);
      }}
    />
  );
}
