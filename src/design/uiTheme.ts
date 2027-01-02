import { accentColor, cleanup, effect, setTheme, type Theme } from "nsh";
import base from "../../theme.json";
import { appearance, standard, type Appearance } from "./appearance";
import { accentContrast } from "./theme";

// 保留文件中的明暗主题和组件间距，只覆盖用户调整的项目。
export function uiTheme(value: Appearance, accent: string | null): Theme | null {
  // 系统强调色只接受以 # 开头的六位十六进制 RGB。
  const system = value.systemAccent && accent && /^#[\da-f]{6}$/i.test(accent) ? accent : null;
  const theme: Record<string, string | number> = {};
  const delta = value.size - standard.size;
  if (delta) {
    theme["text-control"] = `${14 + delta}px`;
    theme["text-control-sm"] = `${12 + delta}px`;
    theme["input-font-size-sm"] = `${14 + delta}px`;
    theme["menu-item-font-size-sm"] = `${14 + delta}px`;
  }
  if (value.family) theme["font-sans"] = value.family;
  if (value.density !== "Default") {
    const spacing = value.density === "Compact" ? -2 : 2;
    theme["control-height"] = `${(value.density === "Compact" ? 28 : 36) + Math.max(0, delta)}px`;
    theme["card-padding"] = `${16 + spacing}px`;
    theme["card-gap"] = `${16 + spacing}px`;
    theme["dialog-padding"] = `${20 + spacing}px`;
    theme["popover-padding"] = `${16 + spacing}px`;
    theme["menu-item-gap"] = `${6 + spacing}px`;
    theme["table-cell-padding-y"] = `${8 + spacing}px`;
  } else if (delta > 0) {
    theme["control-height"] = `${32 + delta}px`;
  }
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
