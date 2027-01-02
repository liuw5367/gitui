import { Select, type SelectItem } from "nsh-ui";
import { Text } from "nsh";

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
      accessibilityLabel={p.label}
      items={p.items}
      value={p.value}
      disabled={p.disabled}
      size={p.compact ? "xs" : undefined}
      placeholder={p.placeholder ?? p.value}
      searchable={p.searchable}
      searchPlaceholder={p.searchPlaceholder}
      empty={p.emptyText ? <Text>{p.emptyText}</Text> : undefined}
      contentStyle={p.popupWidth === undefined ? undefined : { width: p.popupWidth }}
      onChange={(e) => {
        const item = p.items.find((item) => item.value === e.value);
        if (!p.disabled && item && !item.disabled) p.change(item.value);
      }}
    />
  );
}
