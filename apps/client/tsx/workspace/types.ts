export interface TitlebarTab {
  id: number;
  name: string;
  path: string;
  branch: string;
  ahead: number;
  behind: number;
}

export interface BranchChoice {
  label: string;
  name: string;
  reference: string;
  remote: string | null;
  current: boolean;
}

export interface BranchGroup {
  kind: "local" | "remote";
  name: string;
  choices: BranchChoice[];
}

export interface TitlebarLabels {
  addTab: string;
  closeRepository: string;
  closeTab: string;
  copyPath: string;
  reveal: string;
  closeTabsRight: string;
  closeTabsLeft: string;
  closeAllTabs: string;
  branchSearch: string;
  branchNoMatches: string;
  localBranches: string;
  remoteBranches: string;
  currentBranch: string;
  showInHistory: string;
}

export interface TitlebarSnapshot {
  auxiliary: boolean;
  title: string;
  language: string;
  languageToggle: string;
  activeTabId: number | null;
  tabs: TitlebarTab[];
  branchGroups: BranchGroup[];
  branchName: string;
  branchButtonLabel: string;
  leftInset: number;
  rightInset: number;
  labels: TitlebarLabels;
}
