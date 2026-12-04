import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";
import { AppButton } from "../ui/Button";
import { AppIcon } from "../ui/Icon";
import { AppText } from "../ui/Text";

interface ToolbarLabels {
  fetch: string;
  pull: string;
  push: string;
  stash: string;
  reflog: string;
  gitLog: string;
  history: string;
  changes: string;
  showSidebar: string;
  hideSidebar: string;
  showRightPanel: string;
  hideRightPanel: string;
}

interface ToolbarSnapshot {
  mode: "history" | "changes" | "refs" | "git-log" | "agent";
  changeCount: number;
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  labels: ToolbarLabels;
}

/** TSX toolbar over Rust-owned workspace state and command cases. */
export function Toolbar(props: { api: () => AppContentRef | undefined }) {
  const state = signal<ToolbarSnapshot | undefined>(undefined);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.toolbarSnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        state.set(JSON.parse(raw) as ToolbarSnapshot);
      } catch {
        // A stale toolbar snapshot can be dropped while the AppContent host closes.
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
        if (!current) {
          // AppContent initializes theme.json before its first Rust snapshot resolves.
          return <View class="w-full" style={{ height: metrics.toolbarHeight }} />;
        }
        const action = (name: string) => {
          const latest = state();
          if (latest) {
            if (name === "toggle-sidebar") {
              state.set({ ...latest, sidebarOpen: !latest.sidebarOpen });
            } else if (name === "toggle-right-panel") {
              state.set({ ...latest, rightPanelOpen: !latest.rightPanelOpen });
            } else if (name === "history" || name === "changes" || name === "git-log") {
              state.set({ ...latest, mode: name });
            }
          }
          props.api()?.toolbarAction(name);
        };
        return (
          <View
            class="w-full flex-row items-center border-b"
            style={{
              height: metrics.toolbarHeight,
              gap: metrics.toolbarGap,
              paddingHorizontal: metrics.toolbarPaddingHorizontal,
              backgroundColor: color("bar"),
              borderBottomColor: color("line"),
            }}
          >
            <ToggleButton
              label={current.sidebarOpen ? current.labels.hideSidebar : current.labels.showSidebar}
              active={current.sidebarOpen}
              onPress={() => action("toggle-sidebar")}
            />
            <ToolbarSeparator />
            <ToolbarButton label={current.labels.fetch} icon="refresh" onPress={() => action("fetch")} />
            <ToolbarButton label={current.labels.pull} icon="down" onPress={() => action("pull")} />
            <ToolbarButton label={current.labels.push} icon="up" onPress={() => action("push")} />
            <ToolbarSeparator />
            <ToolbarButton label={current.labels.stash} icon="stash" onPress={() => action("stash")} />
            <ToolbarButton label={current.labels.reflog} icon="clock" onPress={() => action("reflog")} />
            <ToolbarButton label={current.labels.gitLog} icon="file" onPress={() => action("git-log")} />
            <View class="flex-1" />
            <ToolbarSeparator />
            <View
              class="flex-row items-center"
              style={{
                height: metrics.toolbarSegmentHeight,
                gap: metrics.toolbarSegmentGap,
                padding: metrics.toolbarSegmentPadding,
                borderRadius: metrics.toolbarSegmentRadius,
                backgroundColor: color("panel2"),
                borderWidth: 1,
                borderColor: color("line-soft"),
              }}
            >
              <ModeButton
                label={current.labels.history}
                selected={current.mode === "history"}
                onPress={() => action("history")}
              />
              <ModeButton
                label={current.labels.changes}
                count={current.changeCount}
                selected={current.mode === "changes"}
                onPress={() => action("changes")}
              />
            </View>
            <ToggleButton
              label={current.rightPanelOpen ? current.labels.hideRightPanel : current.labels.showRightPanel}
              active={current.rightPanelOpen}
              onPress={() => action("toggle-right-panel")}
            />
          </View>
        );
      }}
    </Each>
  );
}

function ToolbarButton(props: { label: string; icon: string; onPress: () => void }) {
  return (
    <AppButton
      tone="ghost"
      accessibilityLabel={props.label}
      class="flex-row items-center justify-center rounded-md border"
      style={{
        height: metrics.toolbarButtonHeight,
        paddingHorizontal: metrics.toolbarButtonPadding,
        gap: metrics.toolbarButtonGap,
      }}
      onPress={props.onPress}
    >
      <AppIcon name={props.icon} size={metrics.toolbarIconSize} tone="secondary" />
      <AppText size="body" tone="secondary">{props.label}</AppText>
    </AppButton>
  );
}

function ToggleButton(props: { label: string; active: boolean; onPress: () => void }) {
  return (
    <AppButton
      tone="ghost"
      accessibilityLabel={props.label}
      class="flex-row items-center justify-center rounded-md border"
      style={{
        width: metrics.toolbarToggleWidth,
        height: metrics.toolbarToggleHeight,
        paddingHorizontal: 0,
      }}
      onPress={props.onPress}
    >
      <AppIcon
        name="sidebar"
        size={metrics.toolbarIconSize}
        tone={props.active ? "accent" : "secondary"}
      />
    </AppButton>
  );
}

function ModeButton(props: { label: string; count?: number; selected: boolean; onPress: () => void }) {
  return (
    <AppButton
      tone="ghost"
      selected={props.selected}
      class="flex-row items-center justify-center rounded-md border"
      style={{
        height: metrics.buttonSmallHeight,
        paddingHorizontal: metrics.toolbarSegmentButtonPadding,
        gap: metrics.gapXs,
        backgroundColor: props.selected ? color("content") : "transparent",
        borderColor: "transparent",
      }}
      onPress={props.onPress}
    >
      <AppText size="body" tone={props.selected ? "primary" : "secondary"}>{props.label}</AppText>
      {props.count !== undefined ? <AppText size="secondary" tone="muted">{props.count}</AppText> : null}
    </AppButton>
  );
}

function ToolbarSeparator() {
  return (
    <View
      style={{
        flexShrink: 0,
        width: metrics.toolbarSeparatorWidth,
        height: metrics.toolbarSeparatorHeight,
        marginHorizontal: metrics.toolbarSeparatorMargin,
        backgroundColor: color("line"),
      }}
    />
  );
}
