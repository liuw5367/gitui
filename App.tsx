import { startDiagnostics, diagnostic } from "./src/diagnostics";
import { isolatedStorage } from "./src/settings/storage";
import { appName } from "./src/appInfo";
import { installMenu } from "./src/settings/menu";
import { settingsOpen } from "./src/settings/shortcuts";
import { layout } from "./src/design/theme";
import { Feedback } from "./src/ui/Feedback";
import { cleanup, keymap, mount, signal } from "nsh";
import { Application, Window } from "nsh/desktop";
import { openGallery } from "./src/ui/Gallery";
import { Browser, exitGuard } from "./src/repository/Browser";

function App() {
  if (!isolatedStorage()) startDiagnostics();
  const visible = signal(true);
  installMenu(() => {
    visible.set(true);
    Window.get("main")?.focus();
  }, openGallery);
  keymap.bind("mod+shift+d", () => {
    if (!settingsOpen()) openGallery();
  });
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
      onClosePress={() => {
        const guard = exitGuard();
        if (guard) guard(() => visible.set(false));
        else visible.set(false);
      }}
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
