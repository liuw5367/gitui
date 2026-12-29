import { powershellArgs } from "../windows";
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
// 一次读取所有家族。组合字体可能没有独立字形文件，仍保留在选择器中。
const enumerateWindows = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName PresentationCore
$locale = [Globalization.CultureInfo]::CurrentUICulture.IetfLanguageTag
$rows = @(foreach ($font in [System.Windows.Media.Fonts]::SystemFontFamilies) {
  $names = @{}
  foreach ($lang in $font.FamilyNames.Keys) {
    $names[$lang.IetfLanguageTag] = $font.FamilyNames[$lang]
  }
  $family = $names['en-us']
  if (!$family) { $family = $font.Source }
  $widths = @()
  try {
    $face = [System.Windows.Media.Typeface]::new($font, [System.Windows.FontStyles]::Normal,
      [System.Windows.FontWeights]::Normal, [System.Windows.FontStretches]::Normal)
    $glyph = $null
    if ($face.TryGetGlyphTypeface([ref]$glyph)) {
      foreach ($code in 105,77,87,48,32) {
        $id = $glyph.CharacterToGlyphMap[$code]
        if (!$id) { break }
        $widths += $glyph.AdvanceWidths[$id]
      }
    }
  } catch { $widths = @() }
  [pscustomobject]@{ family=$family; display=$names[$locale]; widths=$widths }
})
ConvertTo-Json -InputObject $rows -Compress -Depth 4`;

type WindowsFamily = { family: string; display?: string; widths: number[] };
export function windowsFamilies(rows: WindowsFamily[]) {
  const fonts: Font[] = [];
  const seen = new Set<string>();
  for (const { family, display, widths } of rows) {
    if (!family || family.startsWith("@") || seen.has(family.toLowerCase())) continue;
    seen.add(family.toLowerCase());
    // 用 i、M、W、0 和空格的前进宽度估算等宽性，仅用于排序。
    const mono = widths.length === 5 && widths.every((w) => w > 0 && w === widths[0]);
    const label = display && display !== family ? display + " · " + family : family;
    fonts.push({ family, label, mono });
  }
  return fonts;
}

let pending: Promise<Font[]> | undefined;
export async function localFonts() {
  if (!pending) {
    const query = windows
      ? run("powershell.exe", powershellArgs(enumerateWindows), { timeoutMs: 15000 })
      : run("osascript", ["-l", "JavaScript", "-e", enumerate], { timeoutMs: 8000 });
    pending = query
      .then((out) => {
        if (out.code !== 0) throw Error(out.stderr || "Font lookup failed");
        const rows = JSON.parse(out.stdout);
        const fonts: Font[] = windows ? windowsFamilies(rows) : rows;
        return fonts.sort((a, b) => a.family.localeCompare(b.family));
      })
      .finally(() => {
        pending = undefined;
      });
  }
  return pending;
}
