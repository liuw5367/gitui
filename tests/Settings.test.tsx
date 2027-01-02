import { test, expect } from "nsh/test";
import { formatDate } from "../src/settings/format";
import { system, validateTools } from "../src/settings/tools";
test("tool paths exclude relative commands, lists and incorrect basenames", () => {
  validateTools({ ...system, node: "/tmp/tool path/node" });
  for (const git of ["../git", "/bin/sh", "/dir:/bin/git", "/a/../git"])
    expect(() => validateTools({ ...system, git })).toThrow();
});
test("absolute and relative formats use the selected timestamp", () => {
  const instant = new Date(2024, 0, 2, 3, 4, 5).getTime() / 1000;
  expect(formatDate(instant, false, "Absolute")).toBe("2024-01-02 03:04:05");
  expect(formatDate(instant, true, "Absolute")).toBe("2024-01-02 03:04:05");
  expect(formatDate(instant, false, "Compact")).toBe("01/02 03:04");
  expect(formatDate(instant, false, "Relative", instant * 1000 + 7200000)).toBe("2h ago");
});

test("relative dates switch to local calendar dates after seven full days", () => {
  const now = new Date(2027, 0, 10, 12).getTime();
  const ago = (ms: number) => (now - ms) / 1000;
  const minute = 60000;
  const day = 86400000;
  expect(formatDate(ago(59000), false, "Relative", now)).toBe("Just now");
  expect(formatDate(ago(minute), false, "Relative", now)).toBe("1m ago");
  expect(formatDate(ago(60 * minute - 1), false, "Relative", now)).toBe("59m ago");
  expect(formatDate(ago(60 * minute), false, "Relative", now)).toBe("1h ago");
  expect(formatDate(ago(7 * day - 1), false, "Relative", now)).toBe("6d ago");
  expect(formatDate(ago(7 * day), false, "Relative", now)).toBe("Jan 3");
  expect(formatDate(ago(11 * day), false, "Relative", now)).toBe("Dec 30, 2026");
});

import { due, frequency } from "../src/settings/schedule";
test("update preferences migrate and weekly checks wait seven full days", () => {
  const start = 1700000000000,
    week = 7 * 86400000;
  expect(frequency(undefined)).toBe("Weekly");
  expect(frequency("invalid")).toBe("Weekly");
  expect(frequency("Never")).toBe("Never");
  expect(due("Never", 0, start)).toBe(false);
  expect(due("Launch", start, start)).toBe(true);
  expect(due("Weekly", 0, start)).toBe(true);
  expect(due("Weekly", start, start + week - 1)).toBe(false);
  expect(due("Weekly", start, start + week)).toBe(true);
  expect(due("Weekly", start, start - 1)).toBe(true);
});

import { parseAppearance, standard } from "../src/design/appearance";
test("appearance defaults and invalid sizes preserve readable controls", () => {
  expect(parseAppearance()).toEqual(standard);
  expect(parseAppearance({ size: 99, density: "broken" as never })).toEqual(standard);
  expect(parseAppearance({ size: 16, density: "Relaxed" }).size).toBe(16);
});

import {
  workingFileKeys,
  defaultKeys,
  allowed,
  parseKeys,
  upgradeKeys,
  recorded,
} from "../src/settings/actions";
test("keyboard mapping rejects reserved and duplicate combinations and preserves cleared actions", () => {
  const defaults = Object.values(defaultKeys);
  expect(
    Object.keys(defaultKeys).filter((id) => !defaultKeys[id as keyof typeof defaultKeys]),
  ).toEqual(windows ? ["recentTab", "previousFile", "nextFile"] : []);
  const assigned = defaults.filter(Boolean);
  expect(assigned.every(allowed)).toBe(true);
  expect(new Set(assigned).size).toBe(assigned.length);
  for (const key of ["mod+q", "mod+c", "mod+ctrl+f", "a", "shift+s", "escape", "ctrl+ctrl+a"])
    expect(allowed(key)).toBe(false);
  expect(parseKeys({ refresh: defaultKeys.terminal }).terminal).toBe("");
  expect(parseKeys({ refresh: defaultKeys.reflog }).reflog).toBe("");
  expect(parseKeys({ refresh: "mod+o" }).quickFile).toBe("");
  expect(
    upgradeKeys({
      open: "mod+o",
      quickFile: "mod+p",
      findAction: "mod+shift+a",
      searchHistory: "mod+shift+f",
      repositorySearch: "mod+alt+f",
    }),
  ).toEqual(defaultKeys);
  expect(upgradeKeys({ open: "", refresh: "mod+l" }).searchHistory).toBe("");
  expect(upgradeKeys({ open: "" }).open).toBe("");
  expect(parseKeys({ refresh: "mod+1" }).sidebar).toBe("");
  expect(parseKeys({ refresh: "mod+1" }).refresh).toBe("mod+1");
  expect(parseKeys({ refresh: "mod+shift+f" }).repositorySearch).toBe("");
  const upgraded = parseKeys({
    refresh: "mod+p",
    changes: "mod+shift+1",
    branches: "mod+shift+2",
    save: "",
  });
  expect([upgraded.refresh, upgraded.changes, upgraded.branches, upgraded.save]).toEqual([
    "mod+p",
    "mod+shift+1",
    "mod+shift+2",
    "",
  ]);
  expect([upgraded.findAction, upgraded.files, upgraded.details]).toEqual(["", "", ""]);
  expect(parseKeys({ refresh: "" }).refresh).toBe("");
  expect(
    recorded({
      code: "KeyR",
      key: "R",
      modifiers: { platform: !windows, control: windows, alt: false, altGraph: false, shift: true },
    }),
  ).toBe("mod+shift+r");
});

import { gitDefaults, parseGit } from "../src/settings/git";
import { parseStartupPage } from "../src/settings/store";

test("startup page preserves the old reopen preference unless explicitly set", () => {
  expect(parseStartupPage(undefined, false)).toBe("Welcome");
  expect(parseStartupPage(undefined, true)).toBe("Repository");
  expect(parseStartupPage("Repository", false)).toBe("Repository");
  expect(parseStartupPage("Welcome", true)).toBe("Welcome");
});
test("git settings preserve legacy auto stash without silently changing new repositories", () => {
  expect(parseGit()).toEqual(gitDefaults);
  expect(gitDefaults.autoStash).toBe(true);
  expect(parseGit().openCommitDiff).toBe(false);
  expect(parseGit({ openCommitDiff: true }).openCommitDiff).toBe(true);
  expect(parseGit(undefined, true).autoStash).toBe(true);
  expect(parseGit({ autoStash: false }, true).autoStash).toBe(false);
  expect(parseGit({ recent: -1 }).recent).toBe(20);
});

import { historyDefaults, parsePerformance } from "../src/settings/performance";
test("history pagination accepts bounded page sizes and counts", () => {
  expect(parsePerformance({ pages: 0, pageSize: 999999 })).toEqual(historyDefaults);
  const old = { pages: 2, pageSize: 100, statistics: false };
  expect(parsePerformance(old)).toEqual({
    pages: 2,
    pageSize: 100,
  });
});

import { selectionColors } from "../src/design/theme";
test("selection and hover follow the resolved accent in both appearances", () => {
  expect(selectionColors(false, "#ffffff", "#0071e3").selected).toBe("#dbebfb");
  expect(selectionColors(true, "#1d1e21", "#2997ff").selected).toBe("#203d5b");
  for (const night of [false, true]) {
    const canvas = night ? "#1d1e21" : "#ffffff";
    const purple = selectionColors(night, canvas, "#AA44DD");
    const green = selectionColors(night, canvas, "#338844");
    for (const key of ["selected", "selectedHover", "accentHover"] as const)
      expect(purple[key] !== green[key]).toBe(true);
    expect(purple.selectedHover !== purple.selected).toBe(true);
  }
});

import { absoluteFolder, hostPath } from "../src/platform";
test("Windows host paths accept drives and shares without changing POSIX filenames", () => {
  for (const path of ["C:/", "D:\\工作 区\\repo", "\\\\server\\share\\repo"])
    expect(absoluteFolder(path, true)).toBe(true);
  for (const path of ["C:repo", "/repo", "\\\\server", "\\\\?\\C:\\repo", "x:\\bad\0name"])
    expect(absoluteFolder(path, true)).toBe(false);
  expect(hostPath("D:\\work\\repo", true)).toBe("D:/work/repo");
  expect(hostPath("/my\\repo", false)).toBe("/my\\repo");
  expect(absoluteFolder("D:/repo", false)).toBe(false);
});

import { repositoryKey } from "../src/platform";
test("Windows repository protection compares host paths without changing Git paths", () => {
  expect(repositoryKey(String.raw`D:\Work\项目`, true)).toBe(repositoryKey("d:/work//项目/", true));
  expect(repositoryKey(String.raw`\\SERVER\Share\Repo`, true)).toBe("//server/share/repo");
  expect(repositoryKey("C:/", true)).toBe("c:/");
  expect(repositoryKey("C:repo", true) === repositoryKey("C:/repo", true)).toBe(false);
  expect(repositoryKey("/A/B", false)).toBe("/A/B");
  expect(repositoryKey(String.raw`/A\B`, false)).toBe(String.raw`/A\B`);
});

import { primaryModifier, windows } from "../src/platform";
test("Windows records Control as mod and leaves the Windows key to the system", () => {
  const event = {
    key: "p",
    code: "KeyP",
    modifiers: { platform: false, control: true, shift: false, alt: false, altGraph: false },
  };
  expect(primaryModifier(event.modifiers, true)).toBe(true);
  expect(primaryModifier(event.modifiers, false)).toBe(false);
  expect(recorded(event, true)).toBe("mod+p");
  expect(recorded(event, false)).toBe("ctrl+p");
  expect(
    recorded({ ...event, modifiers: { ...event.modifiers, alt: true, altGraph: true } }, true),
  ).toBe("");
  expect(
    recorded({ ...event, modifiers: { ...event.modifiers, platform: true, control: false } }, true),
  ).toBe("");
});

import { searchActions } from "../src/settings/actionSearch";
test("action results prefer enabled matches, exact names and recent ties", () => {
  const rows = ["Push All", "Push origin", "Push", "Pull"].map((title) => ({
    title,
    detail: "",
    keywords: "推送 push",
    disabled: title === "Pull",
  }));
  expect(searchActions(rows, "push").map((x) => x.title)).toEqual([
    "Push",
    "Push All",
    "Push origin",
    "Pull",
  ]);
  expect(searchActions(rows, "推送 ORIGIN")).toEqual([rows[1]]);
  expect(searchActions(rows, "")).toEqual(rows);
});

test("Files shortcuts yield to custom bindings and do not consume Gallery", () => {
  const keys = workingFileKeys(defaultKeys);
  expect(keys.get("Rename…")).toBe("f2");
  expect(keys.get("Duplicate…")).toBe("mod+d");
  expect([...keys.values()].includes("mod+shift+d")).toBe(false);
  const custom = workingFileKeys(parseKeys({ refresh: "f2", open: "mod+d" }));
  expect([...custom.values()]).toEqual(["mod+backspace"]);
});

import { windowsFamilies } from "../src/settings/fonts";
test("Windows fonts retain searchable names and only prioritize complete fixed-width samples", () => {
  const widths = [1, 1, 1, 1, 1];
  expect(
    windowsFamilies([
      { family: "Example", display: "示例", widths },
      { family: "example", widths },
      { family: "@Example", widths },
      { family: "Variable", display: "Variable", widths: [1, 2, 1, 1, 1] },
      { family: "Composite", widths: [] },
    ]),
  ).toEqual([
    { family: "Example", label: "示例 · Example", mono: true },
    { family: "Variable", label: "Variable", mono: false },
    { family: "Composite", label: "Composite", mono: false },
  ]);
});
