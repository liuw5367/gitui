import { expect, open, test } from "nsh/test";
import { standard } from "../src/design/appearance";
import { accentContrast } from "../src/design/theme";
import { sizeOverrides, uiTheme } from "../src/design/uiTheme";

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
  const app = await open("./UiThemePreview.tsx", { platform: "macos", width: 500, height: 440 });
  const baseline = app.texts().find((value) => value.includes(" / "));
  await app.press("Compact theme");
  await app.waitFor("15");
  await app.waitFor("14 / Menlo");
  await app.press("Restore theme");
  await app.waitFor("12");
  expect(baseline !== undefined).toBe(true);
  await app.waitFor(baseline!);
});

test("workspace, focus and independent window track accent preview and restore", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./UiThemePreview.tsx", {
      platform: "macos",
      width: 540,
      height: 400,
      colorScheme,
    });
    const light = colorScheme === "light";
    const initial = Array(4)
      .fill(light ? "#0071e3" : "#2997ff")
      .join(" ");
    await app.press("Show window");
    await app.waitFor(initial);
    await app.waitFor(light ? "#ffffff #dbebfb #19744c" : "#1d1e21 #203d5b #69d8a2");
    for (const button of ["Purple", "Alternate theme"]) {
      await app.press(button);
      await app.waitFor(Array(4).fill("#aa44dd").join(" "));
      await app.waitFor(light ? "#ffffff #f3e5fa #19744c" : "#1d1e21 #422852 #69d8a2");
      await app.press("Reset accent");
      await app.waitFor(initial);
    }
    await app.window("secondary").pressClose();
  }
});

test("density and text changes start from the supplied theme without compounding", () => {
  const tokens = {
    "text-control": "15px",
    "text-control-sm": "calc(var(--text-control) - 1px)",
    "control-height": 35,
    "card-padding": "19px",
    "menu-item-gap": "1px",
  };
  expect(sizeOverrides({ ...standard, size: 11, density: "Compact" }, tokens)).toEqual({
    "text-control": "13px",
    "control-height": "31px",
    "card-padding": "17px",
    "menu-item-gap": "0px",
  });
  expect(sizeOverrides({ ...standard, size: 16, density: "Relaxed" }, tokens)).toEqual({
    "text-control": "18px",
    "control-height": "42px",
    "card-padding": "21px",
    "menu-item-gap": "3px",
  });
  expect(sizeOverrides({ ...standard, size: 14 }, tokens)).toEqual({
    "text-control": "16px",
    "control-height": "36px",
  });
  expect(sizeOverrides(standard, tokens)).toEqual({});
});
