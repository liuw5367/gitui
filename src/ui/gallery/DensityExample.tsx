import { cleanup, effect, token, View, signal } from "nsh";
import { Button, Card, CardContent, Checkbox, Input, Switch, ThemeScope } from "nsh-ui";
import { appearance, densities, standard, type Appearance } from "../../design/appearance";
import { colors } from "../../design/theme";
import { settingsOpen } from "../../settings/shortcuts";
import { Label, Segments } from "../Controls";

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
  let original: Appearance | undefined;
  let owned: Appearance | undefined;
  function preview(next: Appearance) {
    if (settingsOpen()) return;
    if (appearance() !== owned) original = appearance();
    owned = next;
    appearance.set(next);
  }
  function restore() {
    // 设置接管或其他来源更新后，旧预览无权覆盖当前外观。
    if (!settingsOpen() && owned && appearance() === owned && original) appearance.set(original);
    original = undefined;
    owned = undefined;
  }
  const originalSize = () => original?.size ?? appearance().size;
  effect(() => {
    if (settingsOpen()) {
      original = undefined;
      owned = undefined;
    }
  });
  cleanup(restore);
  return (
    <View class="gap-4">
      <Label bold text="Application appearance preview" />
      <Segments
        label="Preview density"
        options={[...densities]}
        value={appearance().density}
        inactive={settingsOpen()}
        change={(density) => {
          const next = densities.find((item) => item === density);
          if (next) preview({ ...appearance(), density: next });
        }}
      />
      <View class="flex-row flex-wrap items-center gap-3">
        <Switch
          accessibilityLabel="Larger preview text"
          disabled={settingsOpen()}
          checked={appearance().size === 16}
          onChange={({ checked }) =>
            preview({
              ...appearance(),
              size: checked ? 16 : originalSize() === 16 ? standard.size : originalSize(),
            })
          }
        >
          Larger text
        </Switch>
        <Switch
          accessibilityLabel="Preview system accent"
          disabled={settingsOpen()}
          checked={appearance().systemAccent}
          onChange={({ checked }) => preview({ ...appearance(), systemAccent: checked })}
        >
          System accent
        </Switch>
        <Button variant="outline" disabled={settingsOpen()} onPress={restore}>
          Restore appearance
        </Button>
      </View>
      <Label
        size="meta"
        tone="muted"
        text={`Control ${token("control-height")} · card gap ${token("card-gap")} · accent ${colors().accent}`}
      />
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
