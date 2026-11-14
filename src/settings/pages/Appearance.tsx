import { signal, Scroll, View } from "nsh";
import { colors, type } from "../../design/theme";
import { densities, type Appearance } from "../../design/appearance";
import { Button, Label, Segments } from "../../ui/Controls";
import { chinese as zh } from "../i18n";
import { FontPicker } from "./FontPicker";

export function AppearancePage(p: { value: Appearance; change: (v: Appearance) => void }) {
  const choosing = signal(false);
  const patch = (v: Partial<Appearance>) => p.change({ ...p.value, ...v });
  return (
    <If
      when={choosing()}
      else={
        <Scroll class="flex-1">
          <View class="gap-3">
            <View class="p-3 gap-3 rounded-lg" style={{ backgroundColor: colors().canvas }}>
              <View class="flex-row items-center gap-2">
                <Label text={zh() ? "界面字体" : "Interface font"} />
                <Label
                  grow
                  text={p.value.family || (zh() ? "系统默认" : "System default")}
                  tone="muted"
                />
                <Button label="Choose font" action={() => choosing.set(true)} />
              </View>
              <View class="flex-row items-center">
                <Label grow text={zh() ? "字号" : "Text size"} />
                <View style={{ width: 290 }}>
                  <Segments
                    label="Interface size"
                    options={["11", "12", "13", "14", "15", "16"]}
                    value={String(p.value.size)}
                    change={(v) => patch({ size: Number(v) })}
                  />
                </View>
              </View>
              <View class="flex-row items-center">
                <Label grow text={zh() ? "显示密度" : "Density"} />
                <View style={{ width: 290 }}>
                  <Segments
                    label="Density"
                    options={[...densities]}
                    value={p.value.density}
                    change={(v) => patch({ density: v as Appearance["density"] })}
                  />
                </View>
              </View>
              <Each of={["motion", "systemAccent"] as const}>
                {(key) => (
                  <View class="flex-row items-center">
                    <Label
                      grow
                      text={
                        key() === "motion"
                          ? zh()
                            ? "面板动画"
                            : "Panel animations"
                          : zh()
                            ? "系统强调色"
                            : "System accent color"
                      }
                    />
                    <View style={{ width: 136 }}>
                      <Segments
                        label={key()}
                        options={["Off", "On"]}
                        value={p.value[key()] ? "On" : "Off"}
                        change={(v) => patch({ [key()]: v === "On" })}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
            <Label bold size="meta" tone="muted" text={zh() ? "界面预览" : "Preview"} />
            <View class="p-3 gap-2 rounded-lg" style={{ backgroundColor: colors().canvas }}>
              <Label bold text="GitUI · Aa 0123 中文" size="title" />
              <View class="flex-row gap-2">
                <Label grow text="feat: 优化设置页面" size="meta" />
                <Label mono text="a83f0d21" tone="accent" size="small" />
              </View>
              <Label
                text={"SettingsPanel.tsx  +23 −8    M  ·  " + type.body + " pt"}
                tone="modified"
                size="meta"
              />
            </View>
          </View>
        </Scroll>
      }
    >
      <FontPicker
        code={false}
        value={p.value.family}
        choose={(family) => {
          patch({ family });
          choosing.set(false);
        }}
        close={() => choosing.set(false)}
      />
    </If>
  );
}
