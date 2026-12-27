import { Spinner } from "./Spinner";
import { cleanup, signal, View } from "nsh";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Hint, Label } from "./Controls";
import { Icon } from "./Icon";

// 顶部工具栏 Fetch 左侧的写入进度胶囊；等待状态不挤占分支与同步操作。
export function OperationStatus(p: { label: string; cancel?: () => void; narrow?: boolean }) {
  const cancelLabel = () => (p.label.startsWith("Fetch") ? "Cancel fetch" : "Cancel push");
  const started = Date.now();
  const seconds = signal(0);
  const timer = setInterval(() => seconds.set(Math.floor((Date.now() - started) / 1000)), 1000);
  cleanup(() => clearInterval(timer));
  return (
    <View
      testID="operation-status"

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
      <Spinner size={12} />
      <View accessibilityLiveRegion="polite">
        <Label text={t(p.label) + "…"} tone="accent" size="meta" bold />
      </View>
      <If when={seconds() >= 3}>
        <Label text={seconds() + "s"} tone="muted" size="meta" />
      </If>
      <If when={!!p.cancel}>
        <View
          role="button"
          focusable
          accessibilityLabel={cancelLabel()}
          tooltip={<Hint label={cancelLabel()} />}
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
