import { cleanup, signal } from "nsh";
import { SelectControl } from "../../ui/Controls";
import { chinese as zh } from "../i18n";
import { localFonts, type Font } from "../fonts";

// 字体选择复用 Select 的搜索与弹出列表，和字号、行距保持同一种控件外观。
export function FontSelect(p: {
  label: string;
  value: string;
  code: boolean;
  width?: number;
  choose: (family: string) => void;
}) {
  const fonts = signal<Font[]>([]);
  const loading = signal(true);
  const error = signal("");
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  void localFonts()
    .then((items) => {
      if (alive)
        fonts.set(p.code ? [...items].sort((a, b) => Number(b.mono) - Number(a.mono)) : items);
    })
    .catch((e) => {
      if (alive) error.set(String(e));
    })
    .finally(() => {
      if (alive) loading.set(false);
    });
  const items = () => {
    const list = fonts().map((f) => ({ value: f.family, title: f.label }));
    if (p.value && !list.some((item) => item.value === p.value))
      list.unshift({ value: p.value, title: p.value });
    if (!p.code) list.unshift({ value: "system", title: zh() ? "系统默认" : "System default" });
    return list;
  };
  return (
    <SelectControl
      label={p.label}
      value={!p.code && !p.value ? "system" : p.value}
      items={items()}
      width={p.width ?? 180}
      popupWidth={260}
      searchable
      searchPlaceholder={zh() ? "搜索本机字体…" : "Search local fonts…"}
      searchAccessibilityLabel={zh() ? "搜索字体" : "Search fonts"}
      emptyText={error() || (loading() ? "…" : zh() ? "没有匹配字体" : "No matching fonts")}
      change={(v) => p.choose(v === "system" ? "" : v)}
    />
  );
}
