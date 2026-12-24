import { createMotion, effect, View } from "nsh";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Hint, Label } from "./Controls";
import { Icon } from "./Icon";

// 顶部工具栏 Fetch 左侧的写入进度胶囊；等待状态不挤占分支与同步操作。
export function OperationStatus(p: { label: string; cancel?: () => void; narrow?: boolean }) {
  const motion = createMotion();
  effect(() => {
    void motion.play("spin");
    return () => motion.reset();
  });
  return (
    <View
      testID="operation-status"
      accessibilityLiveRegion="polite"
      class="flex-row items-center gap-1.5 pl-2"
      style={{
        height: 24,
        paddingRight: p.cancel ? 2 : 8,
        borderRadius: 12,
        backgroundColor: colors().selected,
        flexShrink: 1,
        minWidth: 0,
        maxWidth: p.narrow ? 140 : 260,
      }}
    >
      <View class="shrink-0" style={motion.style}>
        <Icon name="RefreshCw" size={12} color={colors().accent} />
      </View>
      <Label text={t(p.label) + "…"} tone="accent" size="meta" bold />
      <If when={!!p.cancel}>
        <View
          role="button"
          focusable
          accessibilityLabel="Cancel push"
          tooltip={<Hint label="Cancel push" />}
          class="items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10 active:opacity-60"
          style={{ width: 20, height: 20, flexShrink: 0 }}
          onPress={() => p.cancel?.()}
        >
          <Icon name="X" size={12} color={colors().accent} />
        </View>
      </If>
    </View>
  );
}
