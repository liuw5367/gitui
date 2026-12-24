import { Scroll, View } from "nsh";
import { type } from "../../design/theme";
import { densities, type Appearance } from "../../design/appearance";
import { Label, Segments } from "../../ui/Controls";
import { chinese as zh } from "../i18n";
import { FontSelect } from "./FontSelect";
import { card } from "../card";

export function AppearancePage(p: { value: Appearance; change: (v: Appearance) => void }) {
  const patch = (v: Partial<Appearance>) => p.change({ ...p.value, ...v });
  return (
    <Scroll class="flex-1" style={{ marginRight: -20 }}>
      <View class="gap-3" style={{ paddingRight: 20 }}>
        <View class="p-3 gap-3" style={card()}>
          <View class="flex-row items-center gap-2">
            <Label grow text={zh() ? "界面字体" : "Interface font"} />
            <FontSelect
              label="Interface font"
              code={false}
              value={p.value.family}
              width={180}
              choose={(family) => patch({ family })}
            />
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
        <View class="p-3 gap-2" style={card()}>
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
  );
}
