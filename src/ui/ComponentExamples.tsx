import { StatusBadge } from "./StatusBadge";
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
      <Label text="Repository status" bold />
      <View class="flex-row gap-1">
        <StatusBadge tone="modified" text="±12" />
        <StatusBadge tone="positive" text="↑3" />
        <StatusBadge tone="negative" text="↓2" />
      </View>
    </View>
  );
}
