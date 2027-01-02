import { expect, open, test } from "nsh/test";
import { selectionColors } from "../src/design/theme";
import { workspaceNavigationMode } from "../src/repository/workspaceNavigation";

test("workspace navigation removes decoration before labels as space decreases", () => {
  expect(workspaceNavigationMode(360, 13)).toBe("both");
  expect(workspaceNavigationMode(278, 13)).toBe("both");
  expect(workspaceNavigationMode(278, 16)).toBe("text");
  expect(workspaceNavigationMode(264, 16)).toBe("text");
  expect(workspaceNavigationMode(240, 16)).toBe("icons");
});

test("workspace selection and hover have distinct colors in both appearances", () => {
  for (const [night, canvas] of [
    [false, "#FFFFFF"],
    [true, "#202020"],
  ] as const) {
    const colors = selectionColors(night, canvas, "#007AFF");
    expect(
      new Set([
        canvas,
        colors.selected,
        colors.inactiveSelected,
        colors.rowHover,
        colors.selectedHover,
      ]).size,
    ).toBe(5);
  }
});

test("Gallery workspace navigation retains selection when its width changes", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.type("Search components", "Navigation & tabs");
  await app.keyboard.press("enter");
  await app.waitFor("Workspace · Changes");
  // 横向导航增高后，选中线与文字之间应保留空间。
  expect((app.layout("id:gallery-workspace-navigation >> Changes")?.height ?? 0) >= 30).toBe(true);
  await app.press("id:gallery-workspace-navigation >> Branches");
  await app.waitFor("Workspace · Branches");
  await app.press("Narrow sidebar");
  await app.waitFor("Workspace · Branches");
  await app.press("id:gallery-workspace-navigation >> Files");
  await app.waitFor("Workspace · Files");
  await app.press("id:gallery-history-filter-navigation >> Authors");
  await app.waitFor("History filter · Authors");
  await app.press("id:gallery-history-filter-navigation >> More");
  await app.waitFor("History filter · More");
});

test("commit graph selection remains visible when focus leaves the list", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.type("Search components", "Commit Graph");
  await app.keyboard.press("enter");
  const selected = () => app.viewStyle("label:Inspect ab6425ce")?.backgroundColor;
  const inactive = selected();
  let active = inactive;
  for (let i = 0; i < 20 && active === inactive; i++) {
    await app.keyboard.press("tab");
    active = selected();
  }
  expect(!!active && !!inactive && active !== inactive).toBe(true);
  for (let i = 0; i < 20 && selected() !== inactive; i++) await app.keyboard.press("tab");
  expect(selected()).toBe(inactive);
  await app.hover("Inspect 31415926");
  expect(app.viewStyle("label:Inspect 31415926")?.backgroundColor !== inactive).toBe(true);
  await app.waitFor("ab6425ce ← 201fe032, 31415926, ebb002ac");
});
