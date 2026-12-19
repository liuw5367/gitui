export type Preferences = {
  mode: "Unified" | "Split";
  context: number;
  ignore: boolean;
};
export const defaults: Preferences = { mode:"Unified", context:3, ignore:false };
export const storageKey = "diff.preferences.v1";

export function parsePreferences(raw: string | null): Preferences {
  if (!raw) return defaults;
  try {
    const data = JSON.parse(raw);
    return {
      mode:data.mode==="Split" ? "Split" : "Unified",
      context:[3,10,30].includes(data.context) ? data.context : 3,
      ignore:data.ignore===true,
    };
  } catch { return defaults; }
}
