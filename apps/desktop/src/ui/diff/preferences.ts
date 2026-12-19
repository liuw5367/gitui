export type Preferences = {
  mode: "Unified" | "Split";
  context: number;
  ignore: boolean;
  inline: "word" | "char" | "none";
  size: number;
  wrap: boolean;
  numbers: boolean;
  syntax: boolean;
};
export const defaults: Preferences = { mode:"Unified", context:3, ignore:false,
  inline:"word", size:12, wrap:false, numbers:true, syntax:true };
export const storageKey = "diff.preferences.v1";

export function parsePreferences(raw: string | null): Preferences {
  if (!raw) return defaults;
  try {
    const data = JSON.parse(raw);
    return {
      mode:data.mode==="Split" ? "Split" : "Unified",
      context:[3,10,30].includes(data.context) ? data.context : 3,
      ignore:data.ignore===true,
      inline:data.inline==="char" || data.inline==="none" ? data.inline : "word",
      size:[11,12,13,14,16].includes(data.size) ? data.size : 12,
      wrap:data.wrap===true, numbers:data.numbers!==false, syntax:data.syntax!==false,
    };
  } catch { return defaults; }
}
