import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { ActionPicker } from "../../repository/ActionPicker";
export function CommandPaletteExample() {
  const active = signal(true),
    picked = signal("");
  const items = [
    ["Switch repository", "⌘K", "仓库"],
    ["Show File History", "⌥H", "历史"],
    ["Commit", "Check files first", "disabled"],
    ["Open File", "⌘O", "文件"],
  ];
  return (
    <View class="gap-3">
      <Button label="Open picker" action={() => active.set(true)} />
      <Label text={picked()} />
      <View style={{ height: 430 }}>
        <If when={active()}>
          <ActionPicker
            ranked={true}
            label="Example command"
            close={() => active.set(false)}
            rows={items.map(([title, detail, keywords], i) => ({
              id: String(i),
              title,
              detail,
              keywords,
              disabled: keywords === "disabled",
              run: () => {
                picked.set(title + " · " + detail);
                active.set(false);
              },
            }))}
          />
        </If>
      </View>
    </View>
  );
}
