import { View } from "nsh";
import { Hint, iconButtonClass } from "../Controls";
import { Icon, type IconName } from "../Icon";
import { colors, focusRing, layout, type Tone } from "../../design/theme";

// 编辑器与只读预览共用的底部状态栏：统一高度、工具栏底色、分隔线和图标操作尺寸。
export function StatusBar(p: { testID?: string; children?: import("nsh/types").JSX.Element }) {
  return (
    <View
      testID={p.testID ?? "status-bar"}
      class="flex-row items-center gap-2 px-2"
      style={{
        height: layout.status,
        flexShrink: 0,
        borderTopWidth: 1,
        borderColor: colors().line,
        backgroundColor: colors().toolbar,
      }}
    >
      {p.children}
    </View>
  );
}

export function StatusIcon(p: {
  icon: IconName;
  label: string;
  hint?: string;
  tone?: Tone;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const locked = () => !!p.disabled;
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: locked(), selected: p.selected }}
      tooltip={<Hint label={p.hint ?? p.label} />}
      class={iconButtonClass}
      focusVisibleStyle={focusRing()}
      style={{
        width: 22,
        height: 22,
        backgroundColor: p.selected ? colors().selected : undefined,
        opacity: locked() ? 0.48 : 1,
      }}
      onPress={() => {
        if (!locked()) p.onPress();
      }}
    >
      <Icon name={p.icon} size={13} color={colors()[p.selected ? "accent" : (p.tone ?? "muted")]} />
    </View>
  );
}
