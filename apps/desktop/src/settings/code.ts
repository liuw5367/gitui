import { signal, Storage } from "nsh";
import { defaults, families, parsePreferences, storageKey, type Preferences } from "../ui/diff/preferences";
import { localFonts } from "./fonts";

// 工具栏与设置中心共享现有存储。应用打开仓库前读取，避免切换仓库时重置。
export const codeStyle=signal(defaults);
export async function loadCodeStyle() {
  const raw=await Storage.getItem(storageKey);
  const initial=parsePreferences(raw);
  let name:string|undefined;
  try { name=JSON.parse(raw || "{}")?.family; } catch { /* 旧的损坏配置使用默认值。 */ }
  if (typeof name==="string" && !families.includes(name)) {
    const installed=await localFonts().catch(()=>[]);
    if (installed.some(f=>f.family===name)) initial.family=name;
  }
  codeStyle.set(initial);
}
export async function saveCodeStyle(next:Preferences) {
  await Storage.setItem(storageKey,JSON.stringify(next));
  codeStyle.set(next);
}
