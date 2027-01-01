import { token, View, signal } from "nsh";
import { Button, Card, CardContent, Checkbox, Input, ThemeScope } from "nsh-ui";
import { Label } from "../Controls";

const presets = [
  { name: "Compact", height: 28, padding: 14, gap: 14 },
  { name: "Default", height: 32, padding: 16, gap: 16 },
  { name: "Relaxed", height: 36, padding: 18, gap: 18 },
] as const;

function Sample(p: { name: string; gap: number }) {
  const value = signal("");
  const checked = signal(true);
  return (
    <Card>
      <CardContent style={{ gap: p.gap }}>
        <Label bold text={p.name} />
        <Input
          accessibilityLabel={p.name + " input"}
          placeholder="Branch name"
          value={value()}
          onChange={(e) => value.set(e.value)}
        />
        <View class="flex-row items-center gap-2">
          <Checkbox
            accessibilityLabel={p.name + " selection"}
            checked={checked()}
            onChange={(e) => checked.set(e.checked)}
          />
          <Button variant="outline" disabled>
            Disabled
          </Button>
        </View>
      </CardContent>
    </Card>
  );
}

export function DensityExample() {
  return (
    <View class="gap-4">
      <Sample name="Current appearance" gap={token("card-gap")} />
      <Each of={presets}>
        {(preset) => (
          <ThemeScope
            tokens={{
              "control-height": preset().height,
              "card-padding": preset().padding,
              "card-gap": preset().gap,
              "dialog-padding": preset().padding + 4,
              "popover-padding": preset().padding,
            }}
          >
            <Sample name={preset().name} gap={preset().gap} />
          </ThemeScope>
        )}
      </Each>
    </View>
  );
}
