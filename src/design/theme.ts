import { titleBar } from "nsh/desktop";
import { appearance, dimension } from "./appearance";
import { macos, windows } from "../platform";
import { accentColor, colorScheme, LayoutAnimation, reduceMotion } from "nsh";

const light = {
  canvas: "#FFFFFF",
  sidebar: "#F2F3F5",
  toolbar: "#F9F9FA",
  line: "#DDE0E5",
  ink: "#202329",
  muted: "#626A75",
  accent: "#0071E3",
  selected: "#DCEBFF",
  positive: "#19744C",
  negative: "#C33642",
  modified: "#A05D07",
  inlineAddition: "#ABE6BF",
  inlineRemoval: "#FFC1C8",
  addition: "#E0F6E9",
  removal: "#FDE7EA",
  warningSurface: "#FFF1D6",
  chip: "#E6E8ED",
  contrast: "#FFFFFF",
};
const dark: typeof light = {
  canvas: "#1D1E21",
  sidebar: "#242529",
  toolbar: "#292B2F",
  line: "#393D43",
  ink: "#ECEEF2",
  muted: "#ABB1BD",
  accent: "#2997FF",
  selected: "#213E64",
  positive: "#69D8A2",
  negative: "#FF929D",
  modified: "#FFBD66",
  inlineAddition: "#265E43",
  inlineRemoval: "#763942",
  addition: "#16392C",
  removal: "#46262F",
  warningSurface: "#422E17",
  chip: "#35373E",
  contrast: "#101B29",
};

// NSH 提供六位十六进制颜色。混合为不透明色，避免在不同层级的底色上重复叠加。
function mix(from: string, to: string, weight: number) {
  return (
    "#" +
    [1, 3, 5]
      .map((i) => {
        const start = parseInt(from.slice(i, i + 2), 16);
        const end = parseInt(to.slice(i, i + 2), 16);
        return Math.round(start + (end - start) * weight)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

// 系统强调色可能较浅，按相对亮度选择对比文字。
export function accentContrast(color: string) {
  const channels = [1, 3, 5].map((i) => {
    const value = parseInt(color.slice(i, i + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? "#101010" : "#FFFFFF";
}

export function palette(night: boolean, system?: string | null) {
  const base = night ? dark : light;
  const accent = system || base.accent;
  const selected = system ? mix(base.canvas, accent, night ? 0.26 : 0.14) : base.selected;
  return {
    ...base,
    contrast: system ? accentContrast(system) : base.contrast,
    accent,
    selected,
    accentHover: mix(accent, night ? "#FFFFFF" : "#000000", 0.14),
    selectedHover: mix(selected, accent, 0.13),
    focusRing: mix(accent, base.ink, 0.18),
  };
}

// 列表每行都会多次取色，仅在明暗模式或系统强调色变化时重新计算。
let cached: ReturnType<typeof palette> | undefined;
let previousAccent: string | null | undefined;
let previousNight: boolean | undefined;
export const colors = () => {
  const night = colorScheme() === "dark";
  const accent = appearance().systemAccent ? accentColor() : null;
  if (!cached || previousNight !== night || previousAccent !== accent) {
    cached = palette(night, accent);
    previousNight = night;
    previousAccent = accent;
  }
  return cached;
};
export const focusRing = () => ({
  outlineWidth: 2,
  outlineOffset: 1,
  outlineColor: colors().focusRing,
});
export type Tone = keyof ReturnType<typeof palette>;
export const type = {
  get small() {
    return Math.max(10, appearance().size - 2);
  },
  get meta() {
    return Math.max(11, appearance().size - 1);
  },
  get body() {
    return appearance().size;
  },
  get title() {
    return appearance().size + 2;
  },
  get heading() {
    return appearance().size + 9;
  },
};
export const layout = {
  pickerGutter: 12,
  // 工具栏内边距 8 点，侧栏按钮后留 4 点。弹层从工具栏下沿开始。
  // macOS 避开左侧窗口按钮，弹层与仓库按钮共用同一左边距。
  get repositoryLeft() {
    return (macos ? titleBar().left : 0) + 8;
  },
  // Windows 的窗口按钮位于右侧，保留系统报告的宽度。
  get titleBarRight() {
    return (windows ? titleBar().right : 0) + 8;
  },
  sidebar: 278,
  get toolbar() {
    return dimension(36, 38, 42);
  },
  get status() {
    return dimension(27, 30, 34);
  },
  radius: 6,
  get button() {
    return dimension(26, 30, 34);
  },
  get segment() {
    return dimension(23, 25, 28);
  },
  get search() {
    return dimension(26, 28, 32);
  },
  get field() {
    return dimension(28, 32, 36);
  },
  get fileRow() {
    return dimension(20, 22, 26);
  },
  get historyRow() {
    return dimension(24, 28, 32);
  },
};
export const glyph = { file: 13, small: 14, normal: 16, repository: 18 };
const motion = { panel: 160, control: 110 };
export function transition(kind: keyof typeof motion = "panel") {
  if (appearance().motion && !reduceMotion())
    LayoutAnimation.configureNext(LayoutAnimation.create(motion[kind], "easeInEaseOut", "opacity"));
}
