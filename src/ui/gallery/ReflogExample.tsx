import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { ActionPicker } from "../../repository/ActionPicker";
export function ReflogExample() {
  const active = signal(true),
    picked = signal("");
  const items = [
    ["HEAD@{0}  checkout: moving to main", "e00c2001 · 18:32", "e00c2001"],
    ["HEAD@{1}  reset: moving to HEAD~1", "ad9935a8 · 18:20", "ad9935a8"],
    ["HEAD@{2}  commit: restore sidebar", "b90003cf · 18:19", "b90003cf"],
  ];
  return (
    <View class="gap-3">
      <Button label="Open picker" action={() => active.set(true)} />
      <Label text={picked()} />
      <View style={{ height: 430 }}>
        <If when={active()}>
          <ActionPicker
            ranked={false}
            label="Search HEAD reflog"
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
