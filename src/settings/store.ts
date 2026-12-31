import { diagnostic } from "../diagnostics";
import { absoluteFolder } from "../platform";
import { parsePerformance, historyDefaults, type Performance } from "./performance";
import { gitDefaults, parseGit, type GitPreferences } from "./git";
import { defaultKeys, parseKeys, upgradeKeys, type Bindings } from "./actions";
import { loadCodeStyle } from "./code";
import { standard, appearance, parseAppearance, type Appearance } from "../design/appearance";
import { localFonts } from "./fonts";
import type { Scheme } from "./pages/Theme";
import { frequency, type Frequency } from "./schedule";
import { signal, setColorScheme } from "nsh";
import * as Storage from "./storage";
import { configure, detect, system, type Tools, type Runtime } from "./tools";

export type Settings = {
  startupPage: "Welcome" | "Repository";
  performance: Performance;
  git: GitPreferences;
  keys: Bindings;
  appearance: Appearance;
  scheme: Scheme;
  updates: Frequency;
  language: "English" | "中文";
  date: "Compact" | "Absolute" | "Relative";
  tools: Tools;
  roots: string[];
  repositories: string[];
  scanResults?: Record<string, string[]>;
};
export const defaults: Settings = {
  startupPage: "Repository",
  performance: historyDefaults,
  git: gitDefaults,
  keys: defaultKeys,
  appearance: standard,
  scheme: "system",
  updates: "Weekly",
  language: "English",
  date: "Compact",
  tools: system,
  roots: [],
  repositories: [],
};
export const settings = signal<Settings>(defaults);
export const settingsError = signal("");
const key = "gitui.settings.1";
export function parseStartupPage(value: unknown, reopen: unknown): Settings["startupPage"] {
  if (value === "Welcome" || value === "Repository") return value;
  return reopen === false ? "Welcome" : defaults.startupPage;
}
export async function saveSettings(next: Settings, value: Runtime) {
  await Storage.setItem(key, JSON.stringify({ ...next, keyVersion: 2 }));
  configure(value);
  settings.set(next);
  settingsError.set("");
}
export async function saveAutoStash(autoStash: boolean) {
  const next = { ...settings(), git: { ...settings().git, autoStash } };
  await Storage.setItem(key, JSON.stringify({ ...next, keyVersion: 2 }));
  settings.set(next);
}
export async function loadSettings() {
  const started = Date.now();
  try {
    const [raw, stash] = await Promise.all([Storage.getItem(key), Storage.getItem("stash.auto")]);
    const data = raw ? JSON.parse(raw) : {};
    const paths = (list: unknown) =>
      Array.isArray(list) ? list.filter((s) => typeof s === "string" && absoluteFolder(s)) : [];
    const style = parseAppearance(data.appearance);
    // 两种字体同时需要校验时复用本次枚举，不让字体列表常驻内存。
    let lookup: ReturnType<typeof localFonts> | undefined;
    const installed = () => (lookup ??= localFonts().catch(() => []));
    await loadCodeStyle(installed);
    if (style.family && !(await installed()).some((f) => f.family === style.family))
      style.family = "";
    settings.set({
      startupPage: parseStartupPage(data.startupPage, data.git?.reopen),
      performance: parsePerformance(data.performance),
      git: parseGit(data.git, stash == null ? undefined : stash === "true"),
      keys: data.keyVersion === 2 ? parseKeys(data.keys) : upgradeKeys(data.keys),
      appearance: style,
      scheme: data.scheme === "dark" || data.scheme === "light" ? data.scheme : "system",
      updates: frequency(data.updates),
      language: data.language === "中文" ? "中文" : "English",
      date: ["Absolute", "Relative"].includes(data.date) ? data.date : "Compact",
      roots: paths(data.roots),
      repositories: paths(data.repositories),
      tools: { ...system, ...data.tools },
      scanResults:
        data.scanResults && typeof data.scanResults === "object"
          ? Object.fromEntries(
              Object.entries(data.scanResults)
                .filter(([root]) => absoluteFolder(root))
                .map(([root, found]) => [root, paths(found)]),
            )
          : undefined,
    });
    appearance.set(settings().appearance);
    setColorScheme(settings().scheme);
    configure(await detect(settings().tools));
    settingsError.set("");
    diagnostic("settings.ready", { ms: Date.now() - started });
  } catch (e) {
    diagnostic("settings.failed", { error: e });
    settingsError.set(String(e));
  }
}
