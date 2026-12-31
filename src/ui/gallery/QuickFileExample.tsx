import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { QuickFile } from "../../repository/QuickFile";
export function QuickFileExample() {
  const visible = signal(true),
    selected = signal("");
  const paths = ["src/App.tsx", "src/ui/Controls.tsx", "docs/usage.md", "src/icons/branch.svg"];
  return (
    <View class="gap-3">
      <Button label="Find file" action={() => visible.set(true)} />
      <Label text={selected() || "App.tsx:42"} />
      <View style={{ height: 420 }}>
        <If when={visible()}>
          <QuickFile
            loading={false}
            retry={() => {}}
            files={paths.map((path) => ({ path, source: "work", status: "M" }))}
            recent={paths.slice(0, 2)}
            close={() => visible.set(false)}
            open={(file, n) => {
              selected.set(file.path + (n ? ":" + n : ""));
              visible.set(false);
            }}
          />
        </If>
      </View>
    </View>
  );
}
