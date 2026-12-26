import { windows } from "../platform";
import { run } from "process";

export type Font = { family: string; label: string; mono: boolean };
// 让 AppKit 解析当前用户真正可用的字体，保留稳定的 family 用于存储和渲染。
const enumerate = `
ObjC.import("AppKit");
function run() {
  const manager=$.NSFontManager.sharedFontManager;
  const families=ObjC.deepUnwrap(manager.availableFontFamilies);
  return JSON.stringify(families.filter(f=>!f.startsWith(".")).map(family=>{
    const font=manager.fontWithFamilyTraitsWeightSize(family,0,5,13);
    if (!font || font.isNil()) return {family,label:family,mono:false};
    const display=ObjC.unwrap(font.displayName);
    const label=display && !display.startsWith(family)?display+" · "+family:family;
    return {family,label,mono:!!font.isFixedPitch};
  }));
}`;
let pending: Promise<Font[]> | undefined;
export async function localFonts() {
  if (windows)
    return ["Segoe UI", "Consolas"].map((family) => ({
      family,
      label: family,
      mono: family === "Consolas",
    }));
  if (!pending)
    pending = run("osascript", ["-l", "JavaScript", "-e", enumerate], { timeoutMs: 8000 })
      .then((out) => {
        if (out.code !== 0) throw Error(out.stderr || "Font lookup failed");
        return (JSON.parse(out.stdout) as Font[]).sort((a, b) => a.family.localeCompare(b.family));
      })
      .finally(() => {
        pending = undefined;
      });
  return pending;
}
