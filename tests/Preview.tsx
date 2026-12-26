import { appName } from "../src/appInfo";
import { Feedback } from "../src/ui/Feedback";
import { cleanup, keymap, mount, signal } from "nsh";
import { Application, Window } from "nsh/desktop";
import { openGallery } from "../src/ui/Gallery";
import { Shell } from "../src/shell/Shell";

function App() {
  const visible = signal(true);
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
      open={visible()}
      onOpenChange={(event) => visible.set(event.open)}
      defaultSize={{ width: 1160, height: 740 }}
      minSize={{ width: 760, height: 480 }}
    >
      <If when={visible()}>
        <Feedback render={Shell} />
      </If>
    </Window>
  );
}

mount(App);
