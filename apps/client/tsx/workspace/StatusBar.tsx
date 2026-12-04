import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";
import { AppIcon } from "../ui/Icon";
import { AppText } from "../ui/Text";
import type { WorkspaceChromeSnapshot } from "./types";

/** Bottom workspace status bar for notices, changes and source-file encoding. */
export function StatusBar(props: { api: () => AppContentRef | undefined }) {
  const state = signal<WorkspaceChromeSnapshot | undefined>(undefined);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.workspaceChromeSnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        state.set(JSON.parse(raw) as WorkspaceChromeSnapshot);
      } catch {
        // A stale status snapshot can be dropped while the host window closes.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 200);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <Each of={[state()]}>
      {() => {
        const current = state();
        if (!current) return <View class="w-full" style={{ height: metrics.statusBarHeight }} />;
        return (
          <View
            class="w-full flex-row items-center border-t"
            style={{
              height: metrics.statusBarHeight,
              gap: metrics.statusBarGap,
              paddingHorizontal: metrics.statusBarPaddingHorizontal,
              backgroundColor: color("status"),
              borderTopColor: color("line"),
            }}
          >
            {current.notice ? (
              <View class="flex-row items-center min-w-0" style={{ maxWidth: metrics.statusNoticeMaxWidth, gap: metrics.statusNoticeGap }}>
                <AppIcon name="check" size={metrics.statusNoticeIconSize} tone="success" />
                <AppText size="secondary" tone="secondary" numberOfLines={1} class="flex-1 min-w-0">
                  {current.notice}
                </AppText>
              </View>
            ) : null}
            <View class="flex-1" />
            <AppText size="secondary" tone="muted">{current.statusText}</AppText>
            <AppText size="secondary" tone="muted">UTF-8</AppText>
            <AppText size="secondary" tone="muted">LF</AppText>
          </View>
        );
      }}
    </Each>
  );
}
