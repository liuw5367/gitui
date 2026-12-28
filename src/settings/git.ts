export const gitDefaults = {
  staging: false,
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
    staging: data?.staging === true,
    openCommitDiff: data?.openCommitDiff === true,
    loadTemplate: data?.loadTemplate === true,
    clearMessage: data?.clearMessage !== false,
    recent: data?.recent === 10 || data?.recent === 50 ? data.recent : 20,
    autoStash: typeof data?.autoStash === "boolean" ? data.autoStash : previousStash,
    autoAdvance: data?.autoAdvance !== false,
  };
}
