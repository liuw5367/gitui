import { windows } from "../platform";
export const gitDefaults = {
  staging: windows,
  openCommitDiff: false,
  clearMessage: true,
  loadTemplate: false,
  recent: 20,
  autoStash: true,
  autoAdvance: true,
};
export type GitPreferences = typeof gitDefaults;

export function parseGit(
  data?: Partial<GitPreferences>,
  previousStash = gitDefaults.autoStash,
): GitPreferences {
  return {
    staging: typeof data?.staging === "boolean" ? data.staging : gitDefaults.staging,
    openCommitDiff: data?.openCommitDiff === true,
    loadTemplate: data?.loadTemplate === true,
    clearMessage: data?.clearMessage !== false,
    recent: data?.recent === 10 || data?.recent === 50 ? data.recent : 20,
    autoStash: typeof data?.autoStash === "boolean" ? data.autoStash : previousStash,
    autoAdvance: data?.autoAdvance !== false,
  };
}
