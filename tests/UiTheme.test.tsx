import { expect, open, test } from "nsh/test";
import { standard } from "../src/design/appearance";
import { accentContrast } from "../src/design/theme";
import { uiTheme } from "../src/design/uiTheme";

test("UI theme preserves the baseline and overrides only selected settings", () => {
  expect(uiTheme(standard, "#FFFF00")).toBe(null);
  const theme = uiTheme(
    {
      ...standard,
      size: 16,
      density: "Compact",
      family: "Menlo",
      motion: false,
      systemAccent: true,
    },
    "#FFFF00",
  );
  expect(theme?.cssVars.theme?.["card-padding"]).toBe("14px");
  expect(theme?.cssVars.theme?.["text-control-sm"]).toBe("15px");
  expect(theme?.cssVars.theme?.["font-sans"]).toBe("Menlo");
  expect(theme?.cssVars.theme?.duration).toBe(0);
  expect(theme?.cssVars.light?.primary).toBe("#FFFF00");
  expect(theme?.cssVars.dark?.["primary-foreground"]).toBe("#101010");
  expect(accentContrast("#000000")).toBe("#FFFFFF");
  expect(uiTheme({ ...standard, systemAccent: true }, "invalid")).toBe(null);
});

test("native tokens update and return to the original theme", async () => {
  const app = await open("./UiThemePreview.tsx", { platform: "macos", width: 500, height: 240 });
  const baseline = app.texts().find((value) => value.includes(" / "));
  await app.press("Compact theme");
  await app.waitFor("15");
  await app.waitFor("14 / Menlo");
  await app.press("Restore theme");
  await app.waitFor("12");
  if (baseline) await app.waitFor(baseline);
});
