import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";
import { AppButton } from "../ui/Button";
import { AppIcon } from "../ui/Icon";
import { AppText } from "../ui/Text";
import { BranchPicker } from "./BranchPicker";
import { RepositoryTabs } from "./RepositoryTabs";
import type { TitlebarSnapshot } from "./types";

/** TSX titlebar; Rust still owns session, branch commands and native windows. */
export function Titlebar(props: { api: () => AppContentRef | undefined }) {
  const state = signal<TitlebarSnapshot | undefined>(undefined);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.titlebarSnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        state.set(JSON.parse(raw) as TitlebarSnapshot);
      } catch {
        // The AppContent host can close while a snapshot request is in flight.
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
        if (!current) return <View class="w-full" style={{ height: metrics.titlebarHeight }} />;

        const api = () => props.api();
        const snapshot = () => state() ?? current;
        const activateTab = (id: number) => {
          state.update((previous) => previous ? { ...previous, activeTabId: id } : previous);
          api()?.titlebarAction("activate-tab", id, "");
        };
        const moveTab = (id: number, destination: number) => {
          state.update((previous) => {
            if (!previous) return previous;
            const from = previous.tabs.findIndex((tab) => tab.id === id);
            if (from < 0 || destination < 0 || destination >= previous.tabs.length || from === destination) return previous;
            const tabs = [...previous.tabs];
            const [tab] = tabs.splice(from, 1);
            tabs.splice(destination, 0, tab);
            return { ...previous, tabs };
          });
          api()?.moveRepositoryTab(id, destination);
        };

        return (
          <View
            class="w-full flex-row items-center border-b"
            desktop={{ windowDrag: true }}
            style={{
              height: metrics.titlebarHeight,
              gap: metrics.titlebarGap,
              paddingLeft: current.leftInset + metrics.titlebarInset,
              paddingRight: current.rightInset + metrics.titlebarInset,
              backgroundColor: color("titlebar"),
              borderBottomColor: color("line"),
            }}
          >
            <View class="h-full flex-row items-center min-w-0" desktop={{ windowDrag: true }} style={{ flex: 1, gap: metrics.titlebarTabGap }}>
              {current.auxiliary ? (
                <View class="h-full min-w-0 flex-row items-center pl-2">
                  <AppText class="font-semibold" numberOfLines={1}>{current.title}</AppText>
                </View>
              ) : (
                <>
                  <RepositoryTabs
                    snapshot={snapshot}
                    api={api}
                    onActivate={activateTab}
                    onMove={moveTab}
                  />
                  <AppButton
                    tone="ghost"
                    accessibilityLabel={current.labels.addTab}
                    tooltip={current.labels.addTab}
                    hitSlop={{ top: metrics.titlebarButtonHitSlop, right: metrics.titlebarButtonHitSlop, bottom: metrics.titlebarButtonHitSlop }}
                    style={{
                      width: metrics.titlebarButtonWidth,
                      height: metrics.titlebarButtonHeight,
                      paddingHorizontal: 0,
                    }}
                    onPress={() => api()?.titlebarAction("add-tab", 0, "")}
                  >
                    <AppIcon name="plus" size={metrics.titlebarIconSize} tone="secondary" />
                  </AppButton>
                  <View class="h-full min-w-0" desktop={{ windowDrag: true }} style={{ flex: 1 }} />
                </>
              )}
            </View>
            <View class="flex-row items-center" style={{ flexShrink: 0, gap: metrics.titlebarRightGap }}>
              <BranchPicker snapshot={snapshot} api={api} />
              <AppButton
                tone="ghost"
                accessibilityLabel={current.languageToggle}
                tooltip={current.languageToggle}
                style={{
                  width: metrics.titlebarButtonWidth,
                  height: metrics.titlebarButtonHeight,
                  paddingHorizontal: 0,
                }}
                onPress={() => api()?.titlebarAction("toggle-language", 0, "")}
              >
                <AppText size="secondary" tone="secondary">{current.languageToggle}</AppText>
              </AppButton>
            </View>
          </View>
        );
      }}
    </Each>
  );
}
