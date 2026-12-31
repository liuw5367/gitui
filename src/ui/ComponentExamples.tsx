import { View } from "nsh";
import { Label } from "./Controls";
import { ShortcutCaps } from "./ShortcutCaps";

export function ComponentExamples() {
  return (
    <View class="gap-3">
      <Label text="Keyboard shortcuts" bold />
      <View class="flex-row items-center gap-3">
        <ShortcutCaps binding="mod+p" />
        <ShortcutCaps binding="mod+shift+a" changed />
      </View>
    </View>
  );
}
