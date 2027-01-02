import type { MenuButtonItem } from "nsh/base";
import type { MenuItem } from "nsh/desktop";

type Entry = MenuItem | false | undefined | null;
// 条件项可能隐藏整个分组。统一消除开头、结尾和连续分隔线。
export function menuGroups(...groups: Entry[][]): MenuItem[] {
  const result: MenuItem[] = [];
  let divide = false;
  for (const group of groups) {
    divide = true;
    for (const item of group) {
      if (!item) continue;
      if ("type" in item) {
        divide = true;
        continue;
      }
      if (divide && result.length) result.push({ type: "separator" });
      result.push(item);
      divide = false;
    }
  }
  return result;
}

// 先合并文件树公共操作，最后列出丢弃或删除，避免误点。
export function fileActions(actions: MenuItem[], ...common: Entry[][]) {
  const normal: MenuItem[] = [],
    danger: MenuItem[] = [];
  for (const item of actions) {
    if ("destructive" in item && item.destructive) danger.push(item);
    else normal.push(item);
  }
  return menuGroups(normal, ...common, danger);
}

// MenuButton 使用原生内联分组，保留子项的命令 ID 和选中状态。
export function buttonGroups(...groups: MenuButtonItem[][]): MenuButtonItem[] {
  return groups
    .filter((items) => items.length)
    .map((items, i) => ({
      id: "section-" + i,
      label: "",
      inline: true,
      items,
    }));
}

// 桌面菜单打开后可能保留旧的项目，执行前按当前状态核对命令。
export function enabledMenuAction(items: MenuButtonItem[] | undefined, id: string): boolean {
  for (const item of items ?? []) {
    if (item.disabled) continue;
    if (item.items?.length) {
      if (enabledMenuAction(item.items, id)) return true;
    } else if (item.id === id) {
      return true;
    }
  }
  return false;
}
