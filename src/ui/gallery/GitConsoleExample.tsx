import { signal, View } from "nsh";
import { Button } from "../Controls";
import { Workbench } from "../../repository/workbench";
import { OutputLog } from "../../repository/OutputLog";
export function GitConsoleExample() {
  const w = new Workbench({ name: "atlas", root: "/sample/atlas", version: "git version 2" }),
    open = signal(true),
    large = signal(false);
  function reset() {
    w.operations.set(
      ["Push", "Fetch"].map((label, i) => ({
        id: i + 1,
        at: Date.now() - i * 10000,
        label,
        state: i ? "Succeeded" : "Failed",
        duration: 240,
        commands: [
          {
            id: i + 1,
            at: Date.now(),
            command: i ? "git fetch origin" : "git push origin main",
            ms: 240,
            code: i ? 0 : 1,
            stderr: i ? "" : "Rejected · non-fast-forward",
          },
        ],
      })),
    );
    open.set(true);
  }
  reset();
  return (
    <View class="gap-3">
      <Button label="Reload sample log" action={reset} />
      <If when={open()}>
        <View style={{ height: large() ? 520 : 320 }}>
          <OutputLog
            w={w}
            close={() => open.set(false)}
            maximized={large()}
            resize={() => large.set(!large())}
          />
        </View>
      </If>
    </View>
  );
}
