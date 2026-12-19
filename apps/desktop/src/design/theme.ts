import { colorScheme, LayoutAnimation, reduceMotion } from "nsh";

const light = {
  canvas: "#FFFFFF", sidebar: "#F2F3F5", toolbar: "#F9F9FA", line: "#DDE0E5",
  ink: "#202329", muted: "#626A75", accent: "#0767D7", selected: "#DCEBFF",
  positive: "#19744C", negative: "#C33642", modified: "#A05D07",
  inlineAddition:"#ABE6BF", inlineRemoval:"#FFC1C8",
  addition: "#E0F6E9", removal: "#FDE7EA", chip: "#E6E8ED", contrast: "#FFFFFF",
};
const dark: typeof light = {
  canvas: "#1D1E21", sidebar: "#242529", toolbar: "#292B2F", line: "#393D43",
  ink: "#ECEEF2", muted: "#ABB1BD", accent: "#73B4FF", selected: "#213E64",
  positive: "#69D8A2", negative: "#FF929D", modified: "#FFBD66",
  inlineAddition:"#265E43", inlineRemoval:"#763942",
  addition: "#16392C", removal: "#46262F", chip: "#35373E", contrast: "#101B29",
};

export const colors = () => colorScheme() === "dark" ? dark : light;
export type Tone = keyof typeof light;
export const type = { small: 11, meta: 12, body: 13, title: 15, heading: 22 };
export const layout = {
  sidebar: 278, toolbar: 46, status: 30, radius: 6,
  button: 30, segment: 25, search: 28, field: 32, fileRow: 22, historyRow: 28,
};
export const glyph = { file: 13, small: 14, normal: 16, repository: 18 };
const motion = { panel: 160, control: 110 };
export function transition(kind: keyof typeof motion = "panel") {
  if (!reduceMotion()) LayoutAnimation.configureNext(LayoutAnimation.create(motion[kind], "easeInEaseOut", "opacity"));
}
