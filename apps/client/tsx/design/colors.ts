import { token, type Tokens } from "nsh";

/** 应用在 theme.json 中定义的语义色名；Rust 启动时注入 light/dark 值。 */
export type AppColorToken =
  | "content" | "panel" | "panel2" | "sidebar" | "bar" | "titlebar" | "status"
  | "text" | "text2" | "text3" | "line" | "line-soft" | "line-strong"
  | "field" | "field-border" | "btn" | "btn-border" | "blue" | "popover" | "accent-2" | "accent-soft"
  | "danger" | "warn" | "ok" | "purple" | "branch-bg" | "branch-fg" | "hover" | "overlay"
  | "sel" | "sidebar-border" | "add-bg" | "add-fg" | "del-bg" | "del-fg" | "hunk-bg"
  | "tag-bg" | "tag-fg" | "primary-foreground" | "g1" | "g2" | "g3" | "g4";

/** 从 NSH 当前主题读取应用 token，TSX 不复制 light/dark 色值。 */
export function color(name: AppColorToken): string {
  return String(token(name as keyof Tokens));
}
