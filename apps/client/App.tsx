import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";
import { AppContent, Brand, BrandMark } from "app/native";
import type { AppContentRef } from "app/native";
import { AskPass } from "./tsx/pages/auth/AskPass";
import { GalleryWindow } from "./tsx/pages/dev/GalleryWindow";
import { SettingsGeneral } from "./tsx/pages/settings/General";
import { SettingsGit } from "./tsx/pages/settings/Git";
import { SettingsCredentials } from "./tsx/pages/settings/Credentials";
import { SettingsShortcuts } from "./tsx/pages/settings/Shortcuts";
import { SettingsAbout } from "./tsx/pages/settings/About";
import { SettingsAgent } from "./tsx/pages/settings/Agent";
import { RefDialogs } from "./tsx/pages/refs/RefDialogs";
import { CommandPalette } from "./tsx/pages/search/CommandPalette";
import { CommandForm } from "./tsx/pages/search/CommandForm";
import { CommitDialogs } from "./tsx/pages/commit/CommitDialogs";
import { MergePage } from "./tsx/pages/merge/Merge";
import { Workspace } from "./tsx/workspace/Workspace";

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
          commitDialogs={<CommitDialogs api={appContent} />}
          settingsGeneral={<SettingsGeneral api={appContent} />}
          settingsGit={<SettingsGit api={appContent} />}
          settingsCredentials={<SettingsCredentials api={appContent} />}
          settingsShortcuts={<SettingsShortcuts api={appContent} />}
          settingsAbout={<SettingsAbout api={appContent} />}
          settingsAgent={<SettingsAgent api={appContent} />}
          refsDialogs={<RefDialogs api={appContent} />}
          searchPalette={<CommandPalette api={appContent} />}
          searchForm={<CommandForm api={appContent} />}
          mergePage={<MergePage api={appContent} />}
        >
          <Workspace api={appContent} />
        </AppContent>
      </Window>
      <AskPass api={appContent} />
      <GalleryWindow api={appContent} />
    </>
  );
});
