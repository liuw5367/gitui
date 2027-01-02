import { View } from "nsh";
import { colors } from "../../design/theme";
import { Label } from "../../ui/Controls";
import { chinese } from "../i18n";

export const themes = ["system", "light", "dark"] as const;
export type Scheme = (typeof themes)[number];

export function Theme(p: { value: Scheme; change: (v: Scheme) => void }) {
  const labels = ["System", "Light", "Dark"];
  const title = (i: number) => (chinese() ? ["跟随系统", "浅色", "深色"][i] : labels[i]);
  return (
    <View class="flex-row gap-3">
      <Each of={themes}>
        {(scheme, index) => {
          const active = () => p.value === scheme();
          return (
            <View
              class="flex-1 gap-1"
              role="button"
              focusable
              accessibilityLabel={labels[index()]}
              onPress={() => p.change(scheme())}
            >
              <View
                class="rounded-lg p-0.5"
                style={{ borderWidth: 2, borderColor: active() ? colors().accent : colors().line }}
              >
                <View class="flex-row rounded-md overflow-hidden" style={{ height: 66 }}>
                  <Each of={[0, 1]}>
                    {(side) => {
                      const dark = () =>
                        scheme() === "dark" || (scheme() === "system" && side() === 1);
                      return (
                        <View class="flex-1">
                          <View
                            style={{ height: 13, backgroundColor: dark() ? "#44464c" : "#e2e4e9" }}
                          />
                          <View
                            class="flex-1 flex-row"
                            style={{ backgroundColor: dark() ? "#25262a" : "#ffffff" }}
                          >
                            <If when={!side()}>
                              <View
                                style={{
                                  width: "54%",
                                  backgroundColor: dark() ? "#33353a" : "#f0f1f5",
                                }}
                              >
                                <View
                                  class="m-1 rounded"
                                  style={{ height: 9, backgroundColor: colors().accent }}
                                />
                              </View>
                            </If>
                            <View class="flex-1 gap-2 py-2 px-1">
                              <Each of={[1, 2, 3]}>
                                {(n) => (
                                  <View
                                    class="rounded"
                                    style={{
                                      height: 4,
                                      width: n() === 2 ? "70%" : "92%",
                                      backgroundColor: dark() ? "#727681" : "#cbd0d9",
                                    }}
                                  />
                                )}
                              </Each>
                            </View>
                          </View>
                        </View>
                      );
                    }}
                  </Each>
                </View>
              </View>
              <View class="items-center">
                <Label
                  text={title(index())}
                  size="meta"
                  bold={active()}
                  tone={active() ? "accent" : "ink"}
                />
              </View>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
