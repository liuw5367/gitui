import { cleanup, effect, signal, View } from "nsh";
import { NativeChangesSurface, NativeHistoryPreviewSurface, NativeReflogPreviewSurface } from "app/native";
import type { AppContentRef } from "app/native";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";
import { Split, SplitPane } from "../ui/Split";
import { AgentPanel } from "../pages/agent/AgentPanel";
import { CommitPanel } from "../pages/commit/CommitPanel";
import { FileDiff } from "../pages/changes/FileDiff";
import { GitLog } from "../pages/git-log/GitLog";
import { BlameHistoryPanel } from "../pages/history/BlameHistoryPanel";
import { BlamePage } from "../pages/history/Blame";
import { CommitInspector } from "../pages/history/CommitInspector";
import { History } from "../pages/history/History";
import { HistoryDiff } from "../pages/history/HistoryDiff";
import { Reflog } from "../pages/history/Reflog";
import { ReflogDiff } from "../pages/history/ReflogDiff";
import { ReflogInspector } from "../pages/history/ReflogInspector";
import { RefsManager } from "../pages/refs/RefsManager";
import { RefsSidebar } from "../pages/refs/RefsSidebar";
import { SyncDialog } from "../pages/sync/SyncDialog";
import { Welcome } from "../pages/welcome/Welcome";
import { StatusBar } from "./StatusBar";
import { Titlebar } from "./Titlebar";
import { Toolbar } from "./Toolbar";
import { WorkspaceBanners } from "./WorkspaceBanners";
import { WorkspaceStatus } from "./WorkspaceStatus";

interface WorkspaceSnapshot {
  mode: "history" | "changes" | "refs" | "git-log" | "agent" | "blame";
  hasTab: boolean;
  status: "empty" | "loading" | "error" | "ready";
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  refsTab: "refs" | "reflog";
  historyDiff: boolean;
  historyDiffKey: string;
  changesDiff: boolean;
  changesDiffKey: string;
  reflogDiff: boolean;
  reflogDiffKey: string;
}

/** TSX composition root for the titlebar, toolbar and three resizable workspace columns. */
export function Workspace(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<WorkspaceSnapshot | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.workspaceSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        snapshot.set(JSON.parse(serialized) as WorkspaceSnapshot);
      } catch {
        // The main window can close while its workspace state is being read.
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

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const hasRepository = Boolean(current?.hasTab);
    const panelsAvailable = hasRepository && current?.status !== "error";
    const center = () => {
      if (!current || current.status === "empty" || current.status === "error" || current.status === "loading") {
        return <WorkspaceStatus api={props.api} />;
      }
      switch (current.mode) {
        case "history":
          return current.historyDiff
            ? <HistoryDiff key={current.historyDiffKey} api={props.api} />
            : <History api={props.api} />;
        case "changes":
          return current.changesDiff
            ? <FileDiff key={current.changesDiffKey} api={props.api} />
            : <History api={props.api} />;
        case "refs":
          if (current.reflogDiff) return <ReflogDiff key={current.reflogDiffKey} api={props.api} />;
          return current.refsTab === "reflog"
            ? <Reflog api={props.api} />
            : <RefsManager api={props.api} />;
        case "git-log":
          return <GitLog api={props.api} />;
        case "blame":
          return <BlamePage api={props.api} />;
        case "agent":
          return <View class="w-full h-full" />;
      }
    };
    const right = () => {
      if (!current || !panelsAvailable) return <View class="w-full h-full" />;
      switch (current.mode) {
        case "history":
          return <CommitInspector api={props.api} />;
        case "changes":
          return <CommitPanel api={props.api} />;
        case "refs":
          return current.refsTab === "reflog"
            ? <ReflogInspector api={props.api} />
            : <CommitPanel api={props.api} />;
        case "blame":
          return <BlameHistoryPanel api={props.api} />;
        case "agent":
          return <AgentPanel api={props.api} />;
        case "git-log":
          return <View class="w-full h-full" />;
      }
    };

    return (
      <View testID="workspace-tsx" class="relative w-full h-full min-h-0 flex-col overflow-hidden" style={{ backgroundColor: color("content") }}>
        <Titlebar api={props.api} />
        <Toolbar api={props.api} />
        <WorkspaceBanners api={props.api} />
        <Split axis="horizontal" class="w-full min-h-0 flex-1">
          <SplitPane size={metrics.workspaceSidebarWidth} minSize={180} fixed visible={Boolean(current?.sidebarOpen && panelsAvailable)}>
            <RefsSidebar api={props.api} />
          </SplitPane>
          <SplitPane minSize={320}>
            <View class="relative w-full h-full min-w-0 min-h-0 overflow-hidden">
              <NativeChangesSurface />
              <NativeHistoryPreviewSurface />
              <NativeReflogPreviewSurface />
              {center()}
            </View>
          </SplitPane>
          <SplitPane size={metrics.workspaceInspectorWidth} minSize={280} fixed visible={Boolean(current?.rightPanelOpen && panelsAvailable)}>
            {right()}
          </SplitPane>
        </Split>
        <StatusBar api={props.api} />
        <Welcome api={props.api} />
        <SyncDialog api={props.api} />
      </View>
    );
  }}</Each>;
}
