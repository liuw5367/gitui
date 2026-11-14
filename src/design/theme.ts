import { titleBar } from "nsh/desktop";
import { appearance, dimension } from "./appearance";
import { accentColor, colorScheme, LayoutAnimation, reduceMotion } from "nsh";

const light = {
  canvas: "#FFFFFF",
  sidebar: "#F2F3F5",
  toolbar: "#F9F9FA",
  line: "#DDE0E5",
  ink: "#202329",
  muted: "#626A75",
  accent: "#0767D7",
  selected: "#DCEBFF",
  positive: "#19744C",
  negative: "#C33642",
  modified: "#A05D07",
  inlineAddition: "#ABE6BF",
  inlineRemoval: "#FFC1C8",
  addition: "#E0F6E9",
  removal: "#FDE7EA",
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
  accent: "#73B4FF",
  selected: "#213E64",
  positive: "#69D8A2",
  negative: "#FF929D",
  modified: "#FFBD66",
  inlineAddition: "#265E43",
  inlineRemoval: "#763942",
  addition: "#16392C",
  removal: "#46262F",
  chip: "#35373E",
  contrast: "#101B29",
};

export const colors = () => {
  const base = colorScheme() === "dark" ? dark : light;
  const accent = appearance().systemAccent && accentColor();
  return accent ? { ...base, accent } : base;
};
export type Tone = keyof typeof light;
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
  // 工具栏内边距 8 点，侧栏按钮后留 4 点。弹层从工具栏下沿开始。
  // 隐藏系统标题栏后避开原生窗口按钮，弹层与仓库按钮共用同一左边距。
  get repositoryLeft() {
    return Math.max(68, titleBar().left) + 8;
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
