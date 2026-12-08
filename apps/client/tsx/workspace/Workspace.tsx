import { cleanup, effect, signal, View } from "nsh";
import { NativeChangesSurface, NativeHistoryInspector, NativeHistoryPreviewSurface, NativeHistorySnapshotPreview, NativeReflogPreviewSurface } from "app/native";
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

  const panelsAvailable = () => Boolean(snapshot()?.hasTab && snapshot()?.status !== "error");
  const centerPage = () => {
    const current = snapshot();
    if (current?.status !== "ready") return "status";
    switch (current.mode) {
      case "history": return current.historyDiff ? "history-diff" : "history";
      case "changes": return current.changesDiff ? "changes-diff" : "history";
      case "refs": return current.reflogDiff ? "reflog-diff" : current.refsTab;
      default: return current.mode;
    }
  };
  const inspectorPage = () => {
    const current = snapshot();
    if (current?.status === "loading") return "loading";
    if (current?.status !== "ready") return "empty";
    return current.mode === "refs" ? current.refsTab : current.mode;
  };

  return (
    <View testID="workspace-tsx" class="relative w-full h-full min-h-0 flex-col overflow-hidden" style={{ backgroundColor: color("content") }}>
      <Titlebar api={props.api} />
      <Toolbar api={props.api} />
      <WorkspaceBanners api={props.api} />
      <Split axis="horizontal" class="w-full min-h-0 flex-1">
        <SplitPane size={metrics.workspaceSidebarWidth} minSize={180} fixed visible={Boolean(snapshot()?.sidebarOpen && panelsAvailable())}>
          <RefsSidebar api={props.api} />
        </SplitPane>
        <SplitPane minSize={320}>
          <View class="relative w-full h-full min-w-0 min-h-0 overflow-hidden">
            <NativeChangesSurface />
            <NativeHistoryPreviewSurface />
            <NativeHistorySnapshotPreview />
            <NativeReflogPreviewSurface />
            <Each of={[centerPage()]}>{(page) => {
              switch (page()) {
                case "history": return <History api={props.api} />;
                case "history-diff": return <Each of={[snapshot()?.historyDiffKey]}>{() => <HistoryDiff api={props.api} />}</Each>;
                case "changes-diff": return <Each of={[snapshot()?.changesDiffKey]}>{() => <FileDiff api={props.api} />}</Each>;
                case "reflog-diff": return <Each of={[snapshot()?.reflogDiffKey]}>{() => <ReflogDiff api={props.api} />}</Each>;
                case "reflog": return <Reflog api={props.api} />;
                case "refs": return <RefsManager api={props.api} />;
                case "git-log": return <GitLog api={props.api} />;
                case "blame": return <BlamePage api={props.api} />;
                case "status": return <WorkspaceStatus api={props.api} />;
                default: return <View class="w-full h-full" />;
              }
            }}</Each>
          </View>
        </SplitPane>
        <SplitPane size={metrics.workspaceInspectorWidth} minSize={280} fixed visible={Boolean(snapshot()?.rightPanelOpen && panelsAvailable())}>
          <Each of={[inspectorPage()]}>{(page) => {
            switch (page()) {
              case "loading":
              case "history": return <NativeHistoryInspector />;
              case "changes":
              case "refs": return <CommitPanel api={props.api} />;
              case "reflog": return <ReflogInspector api={props.api} />;
              case "blame": return <BlameHistoryPanel api={props.api} />;
              case "agent": return <AgentPanel api={props.api} />;
              default: return <View class="w-full h-full" />;
            }
          }}</Each>
        </SplitPane>
      </Split>
      <StatusBar api={props.api} />
      <Welcome api={props.api} />
      <SyncDialog api={props.api} />
    </View>
  );
}
