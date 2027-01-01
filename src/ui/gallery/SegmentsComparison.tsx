import { signal, token, View } from "nsh";
import { ThemeScope } from "nsh-ui";
import { Label, Segments } from "../Controls";

// 三组共用选择，便于对照相同状态下的边框和背景。
export function SegmentsComparison() {
  const workspace = signal("Changes");
  const appearance = signal("Default");
  const mode = signal("Unified");
  return (
    <View class="flex-row flex-wrap gap-4">
      <Each of={["Official outline", "A · Light outline", "B · Neutral track"]}>
        {(name, index) => (
          <View class="gap-2" style={{ width: 290 }}>
            <Label bold text={name()} />
            <ThemeScope
              tokens={
                index() === 1
                  ? {
                      "toggle-pressed": token("primary").slice(0, 7) + "1a",
                      "toggle-pressed-border": token("primary").slice(0, 7) + "b3",
                      "toggle-pressed-foreground": token("foreground"),
                      "toggle-radius": "6px",
                    }
                  : index() === 2
                    ? {
                        "toggle-outline-border": "transparent",
                        "toggle-pressed": token("card"),
                        "toggle-pressed-border": token("border"),
                        "toggle-pressed-foreground": token("foreground"),
                        "toggle-radius": "6px",
                      }
                    : {}
              }
            >
              <View class="gap-3">
                <View style={{ width: 278 }}>
                  <Label size="meta" tone="muted" text="Workspace · 3 options" />
                  <View
                    style={{
                      ...(index() === 2
                        ? {
                            backgroundColor: token("muted"),
                            borderColor: token("border"),
                            borderWidth: 1,
                            borderRadius: token("radius"),
                            padding: token("tabs-list-padding"),
                          }
                        : {}),
                    }}
                  >
                    <Segments
                      label={name() + " workspace"}
                      options={["Changes", "Branches", "Files"]}
                      value={workspace()}
                      change={workspace.set}
                      disabled="Branches"
                      spacing={index() === 2 ? 0.5 : undefined}
                      badge={{
                        item: "Changes",
                        text: "12",
                        hint: "12 changed files",
                        warning: false,
                      }}
                    />
                  </View>
                </View>
                <View style={{ width: 210 }}>
                  <Label size="meta" tone="muted" text="Density · 3 options" />
                  <View
                    style={
                      index() === 2
                        ? {
                            backgroundColor: token("muted"),
                            borderColor: token("border"),
                            borderWidth: 1,
                            borderRadius: token("radius"),
                            padding: token("tabs-list-padding"),
                          }
                        : undefined
                    }
                  >
                    <Segments
                      label={name() + " density"}
                      options={["Compact", "Default", "Relaxed"]}
                      value={appearance()}
                      change={appearance.set}
                      spacing={index() === 2 ? 0.5 : undefined}
                    />
                  </View>
                </View>
                <View style={{ width: 160 }}>
                  <Label size="meta" tone="muted" text="Diff · 2 options" />
                  <View
                    style={
                      index() === 2
                        ? {
                            backgroundColor: token("muted"),
                            borderColor: token("border"),
                            borderWidth: 1,
                            borderRadius: token("radius"),
                            padding: token("tabs-list-padding"),
                          }
                        : undefined
                    }
                  >
                    <Segments
                      label={name() + " diff"}
                      options={["Unified", "Split"]}
                      value={mode()}
                      change={mode.set}
                      spacing={index() === 2 ? 0.5 : undefined}
                    />
                  </View>
                </View>
              </View>
            </ThemeScope>
          </View>
        )}
      </Each>
      <View class="w-full">
        <Label
          size="meta"
          tone="muted"
          text={"Workspace: " + workspace() + " · Density: " + appearance() + " · Diff: " + mode()}
        />
      </View>
    </View>
  );
}
