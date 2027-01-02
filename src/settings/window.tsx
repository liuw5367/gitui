import { cleanup, effect } from "nsh";
import { Window, currentWindow } from "nsh/desktop";
import { Feedback } from "../ui/Feedback";
import { t } from "./i18n";
import { initialPage } from "./menu";
import { SettingsPanel } from "./SettingsPanel";
import { settingsOpen } from "./shortcuts";

// 设置使用独立普通窗口，保留原生标题栏、拖动和缩放，并记住上次的位置与大小。
export function openSettingsWindow(page: string, open: (path: string) => void) {
  initialPage.set(page);
  settingsOpen.set(true);
  const existing = Window.get("settings");
  if (existing) {
    existing.focus();
    return;
  }
  try {
    Window.open(() => <SettingsWindow open={open} />, {
      id: "settings",
      title: t("Settings"),
      defaultSize: { width: 780, height: 540 },
      minSize: { width: 620, height: 420 },
      defaultPosition: "center",
      restoreBounds: true,
    });
  } catch (error) {
    settingsOpen.set(false);
    throw error;
  }
}

function SettingsWindow(p: { open: (path: string) => void }) {
  const self = currentWindow();
  cleanup(() => settingsOpen.set(false));
  effect(() => {
    if (!settingsOpen()) self.close();
  });
  effect(() => {
    self.set({ title: t("Settings") });
  });
  return (
    <Feedback
      render={() => <SettingsPanel close={() => settingsOpen.set(false)} open={p.open} />}
    />
  );
}
