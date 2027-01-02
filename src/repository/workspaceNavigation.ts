// 侧栏宽度包含两侧留白。字号增大时先隐藏图标，文字仍放不下才使用图标导航。
export function workspaceNavigationMode(width: number, fontSize: number) {
  const extra = Math.max(0, fontSize - 13);
  if (width < 220 + extra * 12) return "icons";
  if (width < 278 + extra * 18) return "text";
  return "both";
}
