import { expect, open, test } from "nsh/test";
import { matchingChanges } from "../src/ui/diff/search";

test("native patch coordinates and complete text coordinates", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 980, height: 640 });
  await app.press("Diff Viewer");
  await app.press("Inspect");
  await app.wait(400);
  expect(app.texts().find((t) => t.startsWith("+"))).toBe(
    '+3 −2 · 2 changes · L19 · title: "仓库",',
  );
  await app.press("Texts");
  await app.press("Switch to unified diff");
  await app.waitFor("Switch to split diff");
  await app.press("Inspect");
  await app.wait(400);
  expect(app.texts().find((t) => t.startsWith("+"))).toBe(
    "+2 −2 · 2 changes · L2 · const item1 = 10;",
  );
});

test("full text navigation and in-memory hunk actions", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 980, height: 520 });
  await app.press("Diff Viewer");
  await app.press("Texts");
  await app.waitFor("Expand and navigate");
  await app.press("Expand and navigate");
  await app.waitUntil(
    () =>
      app.texts().includes("Scroll restored") || app.texts().includes("Scroll range unavailable"),
  );
  expect(app.texts()).toContain("Scroll restored");
  await app.press("Collapse");
  await app.press("Revert first");
  await app.waitUntil(() => app.texts().includes("Reverted in memory"));
  await app.press("Patch");
  await app.press("Texts");
  await app.press("Accept first");
  await app.waitUntil(() => app.texts().includes("Accepted in memory"));
});

import { defaults, parsePreferences } from "../src/ui/diff/preferences";
test("invalid or stale preferences cannot change Git context", () => {
  expect(parsePreferences("bad")).toEqual(defaults);
  expect(parsePreferences(null).diffOverHistory).toBe(false);
  expect(parsePreferences('{"diffOverHistory":true}').diffOverHistory).toBe(true);
  expect(parsePreferences('{"mode":"split","context":99999,"ignore":"false"}')).toEqual(defaults);
  expect(parsePreferences('{"context":10,"mode":"Split"}').context).toBe(10);
});

test("native side diffs and result editor share navigation and accept either side in memory", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 1100, height: 620 });
  await app.type("Search components", "Merge Preview");
  await app.keyboard.press("enter");
  await app.waitFor("Accept left block");
  await app.press("Accept left block");
  await app.press("Last");
  await app.wait(400);
  await app.press("Inspect scroll");
  await app.waitUntil(() => app.texts().includes("Linked · current"));
  await app.press("Accept right block");
  await app.press("Last");
  await app.wait(400);
  await app.press("Inspect scroll");
  await app.waitUntil(() => app.texts().includes("Linked · incoming"));
  await app.press("Test scroll sync");
  await app.waitUntil(() => app.texts().includes("Three panes stable"));
  await app.press("Editor sides");
  await app.press("First");
  await app.wait(300);
  await app.press("Last");
  await app.wait(400);
  await app.press("Inspect scroll");
  await app.wait(150);
  expect(app.texts().includes("Linked · incoming")).toBe(true);
  await app.press("Test scroll sync");
  await app.waitUntil(() => app.texts().includes("Three panes stable"));
});

test("editor preferences migrate and reject unknown fonts or invalid metrics", () => {
  const old = parsePreferences('{"size":14,"wrap":true}');
  expect(old.family).toBe("Menlo");
  expect(old.spacing).toBe(7);
  expect(parsePreferences('{"size":99,"family":"bad","spacing":-1}')).toEqual(defaults);
  const prefs = { ...old, family: "Monaco", spacing: 5, size: 18 };
  expect(parsePreferences(JSON.stringify(prefs))).toEqual({
    ...old,
    family: "Monaco",
    spacing: 5,
    size: 18,
  });
});

test("installed local fonts survive reload and missing fonts fall back without losing size", () => {
  const raw = JSON.stringify({ family: "Local Code", size: 16 });
  expect(parsePreferences(raw, ["Local Code"]).family).toBe("Local Code");
  expect(parsePreferences(raw, []).family).toBe("Menlo");
  expect(parsePreferences(raw, []).size).toBe(16);
});

import { toolbarTop, visibleChanges } from "../src/ui/diff/floating";

test("floating actions avoid neighbouring edits and follow scrolled wrapped rows", () => {
  const rows = visibleChanges(
    [0, 60, 90, 210].map((y, index) => ({
      index,
      bounds: { origin: { x: 0, y }, size: { width: 400, height: index === 2 ? 60 : 20 } },
    })),
    50,
    140,
  );
  expect(rows.length).toBe(2);
  expect(toolbarTop([{ index: 0, top: -10, bottom: 201 }], 0, 140)).toBe(null);
  expect(toolbarTop(rows, 1, 140)).toBe(100);
  expect(toolbarTop(rows, 2, 140)).toBe(100);
  expect(toolbarTop([{ index: 0, top: 45, bottom: 80 }], 0, 140)).toBe(15);
});

test("search maps added, deleted and context text to native change blocks across patch gaps", () => {
  const patch = [
    "--- a/file",
    "+++ b/file",
    "@@ -10,2 +10,2 @@",
    " same",
    "-OLD",
    "+New",
    "@@ -40,2 +40,2 @@",
    " context",
    "-another",
    "+old again",
  ].join("\n");
  const hunks = [1, 3].map((start, index) => ({
    index,
    file: 0,
    oldStart: start,
    newStart: start,
    oldLines: 1,
    newLines: 1,
  }));
  expect(matchingChanges(patch, " old ", hunks)).toEqual([0, 1]);
  expect(matchingChanges(patch, "new", hunks)).toEqual([0]);
  expect(matchingChanges(patch, "context", hunks)).toEqual([1]);
  expect(matchingChanges(patch, "same", hunks)).toEqual([0]);
  expect(matchingChanges(patch, "a/file", hunks)).toEqual([]);
});
