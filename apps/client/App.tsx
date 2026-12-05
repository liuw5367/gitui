import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";
import { AppContent, Brand, BrandMark } from "app/native";
import type { AppContentRef } from "app/native";
import { Welcome } from "./tsx/pages/welcome/Welcome";
import { GitLog } from "./tsx/pages/git-log/GitLog";
import { AskPass } from "./tsx/pages/auth/AskPass";
import { Titlebar } from "./tsx/workspace/Titlebar";
import { Toolbar } from "./tsx/workspace/Toolbar";
import { WorkspaceBanners } from "./tsx/workspace/WorkspaceBanners";
import { StatusBar } from "./tsx/workspace/StatusBar";
import { AgentPanel } from "./tsx/pages/agent/AgentPanel";
import { GalleryWindow } from "./tsx/pages/dev/GalleryWindow";
import { SettingsGeneral } from "./tsx/pages/settings/General";
import { SettingsGit } from "./tsx/pages/settings/Git";
import { SettingsCredentials } from "./tsx/pages/settings/Credentials";
import { SettingsShortcuts } from "./tsx/pages/settings/Shortcuts";
import { SettingsAbout } from "./tsx/pages/settings/About";
import { SettingsAgent } from "./tsx/pages/settings/Agent";
import { WorkspaceStatus } from "./tsx/workspace/WorkspaceStatus";
import { RefsSidebar } from "./tsx/pages/refs/RefsSidebar";
import { RefsManager } from "./tsx/pages/refs/RefsManager";
import { RefDialogs } from "./tsx/pages/refs/RefDialogs";
import { Reflog } from "./tsx/pages/history/Reflog";
import { ReflogInspector } from "./tsx/pages/history/ReflogInspector";
import { CommandPalette } from "./tsx/pages/search/CommandPalette";
import { CommandForm } from "./tsx/pages/search/CommandForm";
import { CommitPanel } from "./tsx/pages/commit/CommitPanel";
import { CommitDialogs } from "./tsx/pages/commit/CommitDialogs";
import { SyncDialog } from "./tsx/pages/sync/SyncDialog";
import { BlamePage } from "./tsx/pages/history/Blame";
import { BlameHistoryPanel } from "./tsx/pages/history/BlameHistoryPanel";
import { History } from "./tsx/pages/history/History";
import { CommitInspector } from "./tsx/pages/history/CommitInspector";
import { FileDiff } from "./tsx/pages/changes/FileDiff";
import { MergePage } from "./tsx/pages/merge/Merge";

mount(() => {
  const appContent = signal<AppContentRef | undefined>(undefined);
  return (
    <>
      <Window
        id="main"
        title={Brand.productName()}
        titleBar={{ style: "hidden", height: 40 }}
        minSize={{ width: 1100, height: 700 }}
        closeOnPress={false}
        defaultSize={{ width: 1392, height: 852 }}
      >
        <AppContent
          ref={(ref) => appContent.set(ref)}
          titlebar={<Titlebar api={appContent} />}
          toolbar={<Toolbar api={appContent} />}
          banners={<WorkspaceBanners api={appContent} />}
          statusbar={<StatusBar api={appContent} />}
          rightPanel={<AgentPanel api={appContent} />}
          blamePanel={<BlameHistoryPanel api={appContent} />}
          commitPanel={<CommitPanel api={appContent} />}
          commitDialogs={<CommitDialogs api={appContent} />}
          settingsGeneral={<SettingsGeneral api={appContent} />}
          settingsGit={<SettingsGit api={appContent} />}
          settingsCredentials={<SettingsCredentials api={appContent} />}
          settingsShortcuts={<SettingsShortcuts api={appContent} />}
          settingsAbout={<SettingsAbout api={appContent} />}
          settingsAgent={<SettingsAgent api={appContent} />}
          workspaceStatus={<WorkspaceStatus api={appContent} />}
          refsSidebar={<RefsSidebar api={appContent} />}
          refsManager={<RefsManager api={appContent} />}
          refsDialogs={<RefDialogs api={appContent} />}
          refsReflog={<Reflog api={appContent} />}
          reflogInspector={<ReflogInspector api={appContent} />}
          historyPage={<History api={appContent} />}
          historyInspector={<CommitInspector api={appContent} />}
          searchPalette={<CommandPalette api={appContent} />}
          searchForm={<CommandForm api={appContent} />}
          mergePage={<MergePage api={appContent} />}
        >
          <>
            <Welcome api={appContent} />
            <GitLog api={appContent} />
            <SyncDialog api={appContent} />
            <BlamePage api={appContent} />
            <FileDiff api={appContent} />
          </>
        </AppContent>
      </Window>
      <AskPass api={appContent} />
      <GalleryWindow api={appContent} />
    </>
  );
});
