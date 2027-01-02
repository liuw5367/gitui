import { View } from "nsh";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";

// 终端和 Git Console 共用标题栏尺寸与底边，内容区在标题栏下方独立伸缩。
export function BottomPanelHeader(p: { children?: JSX.Element }) {
  return (
    <View
      testID="bottom-panel-header"
      class="flex-row items-center pl-3 pr-1 gap-1 h-10"
      style={{
        flexShrink: 0,
        backgroundColor: colors().toolbar,
        borderBottomWidth: 1,
        borderColor: colors().line,
      }}
    >
      {p.children}
    </View>
  );
}
