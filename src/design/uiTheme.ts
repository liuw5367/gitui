import { accentColor, cleanup, effect, setTheme, type Theme } from "nsh";
import base from "../../theme.json";
import { appearance, standard, type Appearance } from "./appearance";
import { accentContrast } from "./theme";

// 每次预览都从文件基准计算。派生字号仍由 NSH 跟随父级，避免重复放大。
export function sizeOverrides(value: Appearance, tokens: Record<string, string | number>) {
  const result: Record<string, string | number> = {};
  function adjust(key: string, by: number) {
    const raw = tokens[key];
    if (!by || raw === undefined) return;
    const text = String(raw);
    const points = Number(text.endsWith("px") ? text.slice(0, -2) : text);
    if (Number.isFinite(points)) result[key] = `${Math.max(0, points + by)}px`;
    else if (!text.includes("var(")) {
      result[key] = `max(0px, calc(${text} ${by > 0 ? "+" : "-"} ${Math.abs(by)}px))`;
    }
  }
  const delta = value.size - standard.size;
  const spacing = value.density === "Default" ? 0 : value.density === "Compact" ? -2 : 2;
  for (const key of [
    "text-control",
    "text-control-sm",
    "input-font-size-sm",
    "menu-item-font-size-sm",
  ])
    adjust(key, delta);
  adjust("control-height", spacing * 2 + Math.max(0, delta));
  for (const key of [
    "card-padding",
    "card-gap",
    "dialog-padding",
    "popover-padding",
    "menu-item-gap",
    "table-cell-padding-y",
  ])
    adjust(key, spacing);
  return result;
}

// 保留文件中的明暗主题和组件间距，只覆盖用户调整的项目。
export function uiTheme(value: Appearance, accent: string | null): Theme | null {
  // 系统强调色只接受以 # 开头的六位十六进制 RGB。
  const system = value.systemAccent && accent && /^#[\da-f]{6}$/i.test(accent) ? accent : null;
  const theme = sizeOverrides(value, base.cssVars.theme);
  if (value.family) theme["font-sans"] = value.family;
  if (!value.motion) theme.duration = 0;
  if (!Object.keys(theme).length && !system) return null;
  const accentVars = system
    ? {
        primary: system,
        "primary-foreground": accentContrast(system),
        "button-link-foreground": system,
        "tabs-metric-selected-foreground": system,
        "tabs-outline-selected-foreground": system,
        ring: system,
        "sidebar-primary": system,
        "sidebar-primary-foreground": accentContrast(system),
        "sidebar-ring": system,
      }
    : {};
  return {
    cssVars: {
      theme: { ...base.cssVars.theme, ...theme },
      light: { ...base.cssVars.light, ...accentVars },
      dark: { ...base.cssVars.dark, ...accentVars },
    },
  };
}

// 应用级主题也覆盖独立窗口和通知，设置预览取消时随信号恢复。
export function installUiTheme() {
  effect(() => {
    const value = appearance();
    setTheme(uiTheme(value, value.systemAccent ? accentColor() : null));
  });
  cleanup(() => setTheme(null));
}
