import { menuItems } from "./commands";
import { cleanup, effect, signal } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { chinese } from "./i18n";
import { settings } from "./store";
import { settingsOpen } from "./shortcuts";

export const initialPage = signal("General");
export const pendingOpen = signal<"open" | "settings" | "Shortcuts" | "Updates" | null>(null);
export const title = (en: string, zh: string) => (chinese() ? zh : en);
export const divider: MenuItem = { type: "separator" };
type BrowserMenu = {
  open: () => void;
  preferences: (page: string) => void;
  recent: () => MenuItem[];
  locked: () => boolean;
};
export const browserMenu = signal<BrowserMenu | null>(null);

export function installMenu(reopen: () => void) {
  function launch(id: "open" | "settings" | "Shortcuts" | "Updates") {
    const browser = browserMenu();
    if (!browser) {
      pendingOpen.set(id);
      reopen();
      return;
    }
    if (settingsOpen() || browser.locked()) return;
    if (id === "open") browser.open();
    else browser.preferences(id === "settings" ? "General" : id);
  }
  effect(() => {
    const browser = browserMenu();
    const disabled = settingsOpen() || !!browser?.locked();
    const keys = settings().keys;
    const item = menuItems(disabled);
    Menu.setApplicationMenu([
      {
        label: "GitUI",
        submenu: [
          { role: "about" },
          {
            label: title("Check for Updates…", "检查更新…"),
            disabled,
            onSelect: () => launch("Updates"),
          },
          divider,
          {
            label: title("Settings…", "设置…"),
            disabled,
            shortcut: keys.settings || undefined,
            onSelect: () => launch("settings"),
          },
          {
            label: title("Keyboard Shortcuts…", "快捷键设置…"),
            disabled,
            onSelect: () => launch("Shortcuts"),
          },
          divider,
          { role: "hide" },
          { role: "hideOthers" },
          { role: "showAll" },
          divider,
          { role: "quit" },
        ],
      },
      {
        label: title("File", "文件"),
        submenu: [
          {
            label: title("Open Repository…", "打开仓库…"),
            disabled,
            shortcut: keys.open || undefined,
            onSelect: () => launch("open"),
          },
          {
            label: title("Open Recent", "打开最近仓库"),
            disabled: disabled || !browser?.recent().length,
            submenu: browser?.recent() ?? [],
          },
          divider,
          { role: "close" },
        ],
      },
      {
        label: title("Edit", "编辑"),
        submenu: [
          { role: "undo" },
          { role: "redo" },
          divider,
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "Git",
        submenu: [
          item("commit"),
          item("commitPush", "Commit and Push", "提交并推送"),
          divider,
          item("fetch", "Fetch", "抓取"),
          item("fetchAll", "Fetch All", "抓取全部"),
          item("pull", "Pull…", "拉取…"),
          item("pullRebase", "Pull with Rebase…", "变基拉取…"),
          item("push", "Push…", "推送…"),
          item("force", "Force Push with Lease…", "带租约强制推送…"),
          divider,
          item("stash", "Stash Changes…", "储藏更改…"),
          item("stashes", "Show Stashes", "显示储藏"),
        ],
      },
      {
        label: title("Branch", "分支"),
        submenu: [
          item("switchBranch"),
          item("create", "New Branch…", "新建分支…"),
          divider,
          item("merge", "Merge into Current…", "合并到当前分支…"),
          item("rebase", "Rebase Current onto…", "将当前分支变基到…"),
          item("pick", "Cherry-pick…", "拣选提交…"),
        ],
      },
      {
        label: title("Window", "窗口"),
        submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "toggleFullScreen" }],
      },
    ]);
  });
  cleanup(() => Menu.setApplicationMenu(null));
}
