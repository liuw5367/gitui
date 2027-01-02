import { startDiagnostics, diagnostic } from "./src/diagnostics";
import { isolatedStorage } from "./src/settings/storage";
import { appName } from "./src/appInfo";
import { installMenu, browserMenu } from "./src/settings/menu";
import { layout } from "./src/design/theme";
import { installUiTheme } from "./src/design/uiTheme";
import { Feedback } from "./src/ui/Feedback";
import { cleanup, keymap, mount, signal } from "nsh";
import { Application, Window } from "nsh/desktop";
import { openGallery } from "./src/ui/Gallery";
import { Browser, exitGuard } from "./src/repository/Browser";
import { useRelativeClock } from "./src/settings/format";

function App() {
  installUiTheme();
  useRelativeClock();
  if (!isolatedStorage()) startDiagnostics();
  Application.setQuitMode("lastWindowClosed");
  const visible = signal(true);
  function requestClose() {
    const guard = exitGuard();
    if (guard) guard(() => visible.set(false));
    else visible.set(false);
  }
  function closeFocusedWindow() {
    const settings = Window.get("settings");
    const gallery = Window.get("gallery");
    if (settings && (settings.state()?.focused || !visible())) settings.close();
    else if (gallery && (gallery.state()?.focused || !visible())) gallery.close();
    else if (!browserMenu()?.closeTab()) requestClose();
  }
  cleanup(keymap.bind("mod+w", closeFocusedWindow, { when: "always" }));
  installMenu(
    () => {
      visible.set(true);
      Window.get("main")?.focus();
    },
    openGallery,
    closeFocusedWindow,
  );
  keymap.bind("mod+shift+d", openGallery);
  cleanup(
    Application.on("reopen", () => {
      visible.set(true);
      Window.get("main")?.focus();
    }),
  );
  return (
    <Window
      id="main"
      title={appName}
      titleBar={{ style: "hidden", controls: "system", height: layout.toolbar }}
      open={visible()}
      closeOnPress={false}
      onClosePress={requestClose}
      onOpenChange={(event) => {
        diagnostic(event.open ? "window.opened" : "window.closed");
        visible.set(event.open);
      }}
      defaultSize={{ width: 1160, height: 740 }}
      minSize={{ width: 760, height: 480 }}
    >
      <If when={visible()}>
        <Feedback render={Browser} />
      </If>
    </Window>
  );
}

mount(App);
