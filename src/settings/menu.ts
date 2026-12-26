import { windows } from "../platform";
import { appName } from "../appInfo";
import { menuItems, keyTitle } from "./commands";
import { cleanup, effect, signal } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { chinese } from "./i18n";
import { settings } from "./store";
import { settingsOpen, shortcut } from "./shortcuts";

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

export function installMenu(reopen: () => void, gallery: () => void, closeWindow: () => void) {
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
  shortcut("settings", () => launch("settings"));
  shortcut("open", () => launch("open"));
  const galleryItem = (): MenuItem => ({
    ...keyTitle(title("Component Gallery", "组件示例"), "mod+shift+d"),
    disabled: settingsOpen(),
    onSelect: gallery,
  });
  effect(() => {
    const browser = browserMenu();
    const disabled = settingsOpen() || !!browser?.locked();
    const keys = settings().keys;
    const item = menuItems(disabled);
    Menu.setApplicationMenu([
      {
        label: appName,
        submenu: [
          { role: "about" },
          {
            label: title("Check for Updates…", "检查更新…"),
            disabled,
            onSelect: () => launch("Updates"),
          },
          divider,
          {
            ...keyTitle(title("Settings…", "设置…"), keys.settings),
            disabled,

            onSelect: () => launch("settings"),
          },
          {
            label: title("Keyboard Shortcuts…", "快捷键设置…"),
            disabled,
            onSelect: () => launch("Shortcuts"),
          },
          divider,
          ...(windows
            ? []
            : [
                { role: "hide" } as const,
                { role: "hideOthers" } as const,
                { role: "showAll" } as const,
                divider,
              ]),
          { role: "quit" },
        ],
      },
      {
        label: title("File", "文件"),
        submenu: [
          {
            ...keyTitle(title("Open Repository…", "打开仓库…"), keys.open),
            disabled,

            onSelect: () => launch("open"),
          },
          {
            label: title("Open Recent", "打开最近仓库"),
            disabled: disabled || !browser?.recent().length,
            submenu: browser?.recent() ?? [],
          },
          divider,
          item("switcher"),
          item("refresh"),
          item("save"),
          divider,
          { label: title("Close Window", "关闭窗口"), shortcut: "mod+w", onSelect: closeWindow },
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
        label: title("View", "视图"),
        submenu: [
          item("sidebar"),
          item("changes"),
          item("branches"),
          item("files"),
          item("details"),
          item("quickFile"),
          item("snapshot"),
          divider,
          item("searchHistory"),
          item("historyBack"),
          item("historyForward"),
          divider,
          item("previous"),
          item("next"),
          item("previousConflict"),
          item("nextConflict"),
          divider,
          galleryItem(),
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
          divider,
          item("activity"),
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
          item("pick", "Cherry-Pick…", "拣选提交…"),
        ],
      },
      {
        label: title("Window", "窗口"),
        submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "toggleFullScreen" }],
      },
      {
        label: title("Help", "帮助"),
        submenu: [galleryItem()],
      },
    ]);
  });
  cleanup(() => Menu.setApplicationMenu(null));
}
