export const gitDefaults = {
  staging: false,
  clearMessage: true,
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
    clearMessage: data?.clearMessage !== false,
    recent: data?.recent === 10 || data?.recent === 50 ? data.recent : 20,
    autoStash: typeof data?.autoStash === "boolean" ? data.autoStash : previousStash,
    autoAdvance: data?.autoAdvance !== false,
  };
}
