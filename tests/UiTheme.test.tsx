import { expect, open, test } from "nsh/test";
import { standard } from "../src/design/appearance";
import { accentContrast } from "../src/design/theme";
import base from "../theme.json";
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
  const padding = parseFloat(String(base.cssVars.theme["card-padding"]));
  const control = parseFloat(String(base.cssVars.theme["text-control"]));
  const height = parseFloat(String(base.cssVars.theme["control-height"]));
  expect(theme?.cssVars.theme?.["card-padding"]).toBe(`${Math.max(0, padding - 2)}px`);
  expect(theme?.cssVars.theme?.["text-control"]).toBe(`${control + 3}px`);
  expect(theme?.cssVars.theme?.["control-height"]).toBe(`${height - 1}px`);
  expect(theme?.cssVars.theme?.["font-sans"]).toBe("Menlo");
  expect(theme?.cssVars.theme?.duration).toBe(0);
  expect(theme?.cssVars.light?.primary).toBe("#FFFF00");
  expect(theme?.cssVars.dark?.["primary-foreground"]).toBe("#101010");
  expect(accentContrast("#000000")).toBe("#FFFFFF");
  expect(uiTheme({ ...standard, systemAccent: true }, "invalid")).toBe(null);
});

test("native tokens update and return to the original theme", async () => {
  const app = await open("./UiThemePreview.tsx", { platform: "macos", width: 500, height: 440 });
  const baseline = app.texts().find((value) => value.startsWith("Metrics "));
  expect(baseline !== undefined).toBe(true);
  const [padding, size, family] = baseline!.slice("Metrics ".length).split(" / ");
  await app.press("Compact theme");
  await app.waitFor(`Metrics ${Math.max(0, Number(padding) - 2)} / ${Number(size) + 3} / Menlo`);
  await app.press("Restore theme");
  await app.waitFor(`Metrics ${padding} / ${size} / ${family}`);
});

test("workspace, focus and independent window track accent preview and restore", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./UiThemePreview.tsx", {
      platform: "macos",
      width: 540,
      height: 400,
      colorScheme,
    });
    const surface = app.texts().find((value) => value.startsWith("Surface "));
    const gitTones = app.texts().find((value) => value.startsWith("Git tones "));
    expect(surface !== undefined && gitTones !== undefined).toBe(true);
    const [canvas, selected, git] = surface!.slice("Surface ".length).split(" ");
    await app.press("Show window");
    await app.waitUntil(() => {
      const line = app.texts().find((value) => value.startsWith("Colors "));
      return !!line && line.trim().split(" ").length === 5;
    });
    const windowBaseline = app.texts().find((value) => value.startsWith("Colors "))!;
    const accent = windowBaseline.split(" ")[1];
    expect(windowBaseline.split(" ")[4]).toBe(accent);
    for (const button of ["Purple", "Alternate theme"]) {
      await app.press(button);
      await app.waitFor("Colors #aa44dd #aa44dd #aa44dd #aa44dd");
      await app.waitUntil(() => {
        const line = app.texts().find((value) => value.startsWith("Surface "));
        const [, nextCanvas, nextSelection, nextGit] = (line ?? "").split(" ");
        return (
          nextCanvas === canvas &&
          nextGit === git &&
          (accent === "#aa44dd" || nextSelection !== selected)
        );
      });
      await app.waitFor(gitTones!);
      await app.press("Reset accent");
      await app.waitFor(windowBaseline);
      await app.waitFor(`Surface ${canvas} ${selected} ${git}`);
      await app.waitFor(gitTones!);
    }
    await app.window("secondary").pressClose();
  }
});

test("Studio color groups preserve the baseline and resolve native color references", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./UiThemePreview.tsx", {
      platform: "macos",
      width: 540,
      height: 400,
      colorScheme,
    });
    const surface = app.texts().find((value) => value.startsWith("Surface "));
    const baseline = app.texts().find((value) => value.startsWith("Colors "));
    const card = app.texts().find((value) => value.startsWith("Card "));
    const gitTones = app.texts().find((value) => value.startsWith("Git tones "));
    expect(
      surface !== undefined &&
        baseline !== undefined &&
        card !== undefined &&
        gitTones !== undefined,
    ).toBe(true);
    const git = surface!.split(" ")[3];
    const canvas = colorScheme === "light" ? "#ffffff" : "#000000";
    // 固定白底和黑底下分别按浅色 14%、深色 26% 混合紫色。
    const selected = colorScheme === "light" ? "#ebe5fd" : "#1e123f";
    await app.press("Studio palette");
    await app.waitFor(`Surface ${canvas} ${selected} ${git}`);
    await app.waitUntil(() =>
      app.texts().some((value) => value.startsWith("Colors #7245f2 #7245f2 #7245f2")),
    );
    await app.waitFor(`Card ${canvas}ff / #00000040`);
    await app.waitFor(gitTones!);
    await app.press("Reset accent");
    await app.waitFor(surface!);
    await app.waitFor(baseline!);
    await app.waitFor(card!);
    await app.waitFor(gitTones!);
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
