import { signal } from "nsh";
import * as Storage from "./storage";
import {
  defaults,
  families,
  parsePreferences,
  storageKey,
  type Preferences,
} from "../ui/diff/preferences";
import type { Font } from "./fonts";

// 工具栏与设置中心共享现有存储。应用打开仓库前读取，避免切换仓库时重置。
export const codeStyle = signal(defaults);
export async function loadCodeStyle(installed: () => Promise<Font[]>) {
  const raw = await Storage.getItem(storageKey);

  let name: string | undefined;
  try {
    name = JSON.parse(raw || "{}")?.family;
  } catch {
    /* 旧的损坏配置使用默认值。 */
  }
  const available =
    typeof name === "string" && !families.includes(name)
      ? (await installed()).map((f) => f.family)
      : families;
  codeStyle.set(parsePreferences(raw, available));
}
export async function saveCodeStyle(next: Preferences) {
  await Storage.setItem(storageKey, JSON.stringify(next));
  codeStyle.set(next);
}
