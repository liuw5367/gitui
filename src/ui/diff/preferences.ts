import { monoFamily, windows } from "../../platform";
export const families = windows
  ? [monoFamily, "Courier New"]
  : [monoFamily, "Monaco", "Courier New"];
export const sizes = Array.from({ length: 25 }, (_, i) => i + 8);
export const spacings = Array.from({ length: 17 }, (_, i) => i);
export type Preferences = {
  mode: "Unified" | "Split";
  context: number;
  ignore: boolean;
  inline: "word" | "char" | "none";
  size: number;
  family: string;
  spacing: number;
  wrap: boolean;
  previewTabs: boolean;
  diffOverHistory: boolean;
  numbers: boolean;
  syntax: boolean;
};
export const defaults: Preferences = {
  mode: "Unified",
  context: 3,
  ignore: false,
  inline: "word",
  size: 12,
  family: monoFamily,
  spacing: 7,
  wrap: false,
  previewTabs: false,
  diffOverHistory: false,
  numbers: true,
  syntax: true,
};
export const storageKey = "diff.preferences.v1";

export function parsePreferences(
  raw: string | null,
  available: readonly string[] = families,
): Preferences {
  if (!raw) return defaults;
  try {
    const data = JSON.parse(raw);
    return {
      mode: data.mode === "Split" ? "Split" : "Unified",
      context: [3, 10, 30].includes(data.context) ? data.context : 3,
      ignore: data.ignore === true,
      inline: data.inline === "char" || data.inline === "none" ? data.inline : "word",
      family: available.includes(data.family) ? data.family : defaults.family,
      spacing: spacings.includes(data.spacing) ? data.spacing : defaults.spacing,
      size: sizes.includes(data.size) ? data.size : 12,
      wrap: data.wrap === true,
      previewTabs: data.previewTabs === true,
      diffOverHistory: data.diffOverHistory === true,
      numbers: data.numbers !== false,
      syntax: data.syntax !== false,
    };
  } catch {
    return defaults;
  }
}
