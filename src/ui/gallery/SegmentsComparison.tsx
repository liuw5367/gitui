import { signal, View } from "nsh";
import { Label, Segments } from "../Controls";

// 示例使用与设置和差异视图相同的中性底轨。
export function SegmentsComparison() {
  const appearance = signal("Default");
  const mode = signal("Unified");
  return (
    <View class="gap-4">
      <View style={{ width: 250 }}>
        <Label size="meta" tone="muted" text="Density · 3 options" />
        <Segments
          label="Density"
          options={["Compact", "Default", "Relaxed"]}
          value={appearance()}
          change={appearance.set}
        />
      </View>
      <View style={{ width: 180 }}>
        <Label size="meta" tone="muted" text="Diff · 2 options" />
        <Segments label="Diff" options={["Unified", "Split"]} value={mode()} change={mode.set} />
      </View>
      <Label size="meta" tone="muted" text={"Density: " + appearance() + " · Diff: " + mode()} />
    </View>
  );
}
