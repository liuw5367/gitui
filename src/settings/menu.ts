import { macos, windows } from "../platform";
import { appName } from "../appInfo";
import { menuItems, keyTitle } from "./commands";
import { cleanup, effect, signal } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { chinese } from "./i18n";
import { settings } from "./store";
import { shortcut } from "./shortcuts";
import { openRepository } from "./release";

export const initialPage = signal("General");
export const pendingOpen = signal<"open" | "settings" | "Shortcuts" | "Updates" | null>(null);
export const title = (en: string, zh: string) => (chinese() ? zh : en);
export const divider: MenuItem = { type: "separator" };
type BrowserMenu = {
  open: () => void;
  preferences: (page: string) => void;
  recent: () => MenuItem[];
  locked: () => boolean;
  closeTab: () => boolean;
  editing: () => boolean;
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
    if (browser.locked()) return;
    if (id === "open") browser.open();
    else browser.preferences(id === "settings" ? "General" : id);
  }
  shortcut("settings", () => launch("settings"));
  shortcut("open", () => launch("open"));
  const galleryItem = (): MenuItem => ({
    ...keyTitle(title("Component Gallery", "组件示例"), "mod+shift+d"),
    onSelect: gallery,
  });
  effect(() => {
    const browser = browserMenu();
    const disabled = !!browser?.locked();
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
          {
            label: browser?.editing()
              ? title("Close Tab", "关闭标签")
              : title("Close Window", "关闭窗口"),
            shortcut: "mod+w",
            onSelect: closeWindow,
          },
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
          item("reading"),
          item("changes"),
          item("branches"),
          item("files"),
          item("details"),
          item("findAction"),
          item("quickFile"),
          item("repositorySearch"),
          item("recentTab"),
          item("reopenTab"),
          item("snapshot"),
          divider,
          item("searchHistory"),
          item("historyBack"),
          item("historyForward"),
          divider,
          item("previousFile"),
          item("nextFile"),
          item("previous"),
          item("next"),
          item("previousConflict"),
          item("nextConflict"),
          ...(windows ? [divider, galleryItem()] : []),
        ],
      },
      {
        label: "Git",
        submenu: [
          item("commit"),
          item("commitPush"),
          divider,
          item("fetch"),
          item("fetchAll"),
          item("pull"),
          item("pullRebase"),
          item("push"),
          item("force"),
          divider,
          item("stash"),
          item("stashes"),
          divider,
          item("reflog"),
          item("activity"),
        ],
      },
      {
        label: title("Branch", "分支"),
        submenu: [
          item("switchBranch"),
          item("create"),
          divider,
          item("merge"),
          item("rebase"),
          item("pick"),
        ],
      },
      {
        label: title("Window", "窗口"),
        submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "toggleFullScreen" }],
      },
      {
        label: title("Help", "帮助"),
        submenu: [
          ...(macos
            ? [
                {
                  label: title("Report an Issue", "问题反馈"),
                  onSelect: () =>
                    void openRepository("issues").catch((error) => console.warn(String(error))),
                },
                {
                  label: title("Release History", "版本记录"),
                  onSelect: () =>
                    void openRepository("releases").catch((error) => console.warn(String(error))),
                },
                divider,
              ]
            : []),
          galleryItem(),
        ],
      },
    ]);
  });
  cleanup(() => Menu.setApplicationMenu(null));
}
