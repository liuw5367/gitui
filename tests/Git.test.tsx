import { test, expect } from "nsh/test";
import { status, withStats, changedPaths, commits } from "../src/git/parse";

test("NUL status preserves both sides and special paths", () => {
  const rows = status("MM a\nb\0R  新\0旧\0?? -x\0UU c\0");
  expect(rows.map((r) => r.source).join()).toBe("index,work,index,untracked,conflict");
  expect(rows[2].oldPath).toBe("旧");
  expect(rows[0].path).toBe("a\nb");
});

test("numstat, binary, rename and merge parents", () => {
  const rows = withStats(
    changedPaths("R100\0old\0a\tb\0M\0image\0"),
    "4\t2\t\0old\0a\tb\0-\t-\timage\0",
  );
  expect(rows[0].deleted).toBe(2);
  expect(rows[1].binary).toBe(true);
  expect(
    commits(["hash", "a b", "name", "email", "user", "1", "2", "title", ""].join("\0"))[0].parents
      .length,
  ).toBe(2);
});

import { defaults, reconcile, nextChange } from "../src/repository/changelists";
test("changelists preserve renames without duplicating staged paths", () => {
  const state = defaults();
  state.lists.push({ id: "custom", title: "Work" });
  state.assignments = [["old", "custom"]];
  const updated = reconcile(state, status("RM new\0old\0?? tmp\0"));
  expect(updated.assignments.length).toBe(1);
  expect(updated.assignments[0].join()).toBe("new,custom");
});

import { describePatch } from "../src/git/diff";

test("metadata distinguishes empty files, links, mode changes and patch content", () => {
  expect(describePatch("new file mode 100644\n", "A").message).toBe("Empty file · added");
  expect(describePatch("deleted file mode 100644\n", "D").message).toBe("Empty file · deleted");
  expect(describePatch("old mode 100644\nnew mode 100755\n", "M").message).toBe(
    "Mode · 100644 → 100755",
  );
  expect(describePatch("index abc..def 120000\n@@ -1 +1 @@\n-a\n+b\n", "M").info).toBe(
    "Symbolic link · target",
  );
  expect(describePatch("index abc..def 160000\n@@ -1 +1 @@\n-a\n+b\n", "M").info).toBe(
    "Submodule · revision",
  );
  expect(describePatch("diff --git a/b b/b\n@@ -1 +1 @@\n-a\n+old mode 100755\n", "M").info).toBe(
    undefined,
  );
});

import { images, targets, imagePath } from "../src/git/media";
test("image comparisons use the right side of the index and preserve old paths", () => {
  expect(imagePath("old/头像.JPEG")).toBe(true);
  for (const ext of ["bmp", "ICO", "icns", "TIF", "tiff", "HEIC", "heif", "avif"])
    expect(imagePath("x." + ext)).toBe(true);
  expect(imagePath("logo.svg")).toBe(false);
  expect(targets({ source: "work", status: "M", path: "x.png" }, null).map((t) => t.label)).toEqual(
    ["Index", "Working Tree"],
  );
  expect(targets({ source: "index", status: "R", path: "a.png", oldPath: "b.png" }, null)).toEqual([
    { label: "HEAD", path: "b.png", ref: "HEAD" },
    { label: "Index", path: "a.png", ref: ":" },
  ]);
  expect(targets({ source: "untracked", status: "?", path: "x.png" }, null)).toEqual([
    { label: "Working Tree", path: "x.png" },
  ]);
});

import { previewScanner, previewLimit } from "../src/git/previewLimit";

test("preview bounds include unterminated lines without counting a trailing newline twice", () => {
  const scan = previewScanner();
  expect(!scan("x".repeat(32768))).toBe(true);
  expect(scan("x")).toBe("Line too long to preview");
  const rows = previewScanner();
  expect(!rows("\n".repeat(49999) + "last")).toBe(true);
  expect(!rows(" line\n")).toBe(true);
  expect(rows("next")).toBe("Too many lines to preview");
  expect(!previewLimit("")).toBe(true);
  expect(!previewLimit("x".repeat(32768) + "\n")).toBe(true);
  expect(previewLimit("x".repeat(32769))).toBe("Line too long to preview");
  expect(!previewLimit("\n".repeat(50000))).toBe(true);
  expect(previewLimit("\n".repeat(50000) + "x")).toBe("Too many lines to preview");
});

test("staging keeps review on the original side until it is empty", () => {
  for (const [from, to] of [
    [" M", "M "],
    ["M ", " M"],
  ]) {
    const previous = status(from + " a\0" + from + " b\0");
    expect(nextChange(previous[0], previous, status(to + " a\0" + from + " b\0"), true)?.path).toBe(
      "b",
    );
    expect(nextChange(previous[0], previous, status("MM a\0" + from + " b\0"), true)?.path).toBe(
      "a",
    );
    expect(nextChange(previous[0], previous, status(to + " a\0"), true)?.path).toBe("a");
  }
});

test("file refresh follows a rename then the next surviving neighbour", () => {
  const before = status(" M first\0 M old\0 M last\0");
  expect(nextChange(before[1], before, status("R  new\0old\0 M first\0"))?.path).toBe("new");
  expect(nextChange(before[1], before, status(" M first\0 M last\0"))?.path).toBe("last");
  expect(nextChange(before[1], before, status(" M first\0"))?.path).toBe("first");
  const both = status("MM last\0");
  expect(nextChange(before[1], before, both)?.source).toBe("work");
  expect(nextChange(before[1], before, [...both].reverse())?.source).toBe("work");
  expect(nextChange(before[1], before, status("R  after\0last\0 M first\0"))?.path).toBe("after");
  expect(nextChange(before[1], before, status("UU other\0"))).toBe(undefined);
});

import { relativePath } from "../src/ui/files/Markdown";
test("markdown references stay in the current repository", () => {
  expect(relativePath("docs/intro.md", "../images/a%20b.png")).toBe("images/a b.png");
  for (const path of [
    "//example.com/image.png",
    "https://example.com",
    "file:///tmp/x",
    "../%2e%2e/test",
    "../.Git/config",
    "%2Fetc",
    "%00",
    "%FF",
  ])
    expect(relativePath("docs/a.md", path)).toBe(undefined);
});

import { destination, within } from "../src/git/fileOperation";
test("working file operations accept one name inside a validated parent", () => {
  const req = { action: "Rename…" as const, path: "目录/a", folder: false };
  expect(destination(req, "B b")).toBe("目录/B b");
  expect(destination({ ...req, action: "New File…", folder: true }, "b")).toBe("目录/a/b");
  expect(within("abc/file", "a")).toBe(false);
  for (const name of ["", "..", "../x", "/a", ".GiT", "a\0b", "x:y"]) {
    let rejected = false;
    try {
      destination(req, name);
    } catch {
      rejected = true;
    }
    expect(rejected).toBe(true);
  }
});

import { tabTitles } from "../src/ui/files/editorStatus";
test("editor tabs use only the parent directories needed for disambiguation", () => {
  const names = tabTitles(["a/src/x.ts", "b/src/x.ts", "x.ts", "single/name.md"]);
  expect([...names.values()]).toEqual(["a/src/x.ts", "b/src/x.ts", "./x.ts", "name.md"]);
});

import { staticSvg } from "../src/ui/diff/SvgPreview";
test("static vector preview refuses active and externally referenced content", () => {
  const picture = staticSvg('<svg viewBox="0 0 24 18"><path d="M0 0L1 1"/></svg>', "Index");
  expect(picture.width).toBe(24);
  expect(picture.height).toBe(18);
  for (const item of [
    "<script/>",
    '<image href="file:///tmp/x"/>',
    '<path onload="a()"/>',
    "<style/>",
    '<path fill="url(https://example.com)"/>',
    "<!ENTITY x>",
  ]) {
    expect(staticSvg("<svg>" + item + "</svg>", "test").src).toBe(undefined);
  }
});

test("lists survive conflicts and reject dangling untracked owners and active ids", () => {
  const state = defaults();
  state.lists.push({ id: "feature", title: "Feature" });
  state.active = "missing";
  state.assignments = [
    ["a", "feature"],
    ["b", "missing"],
  ];
  const during = reconcile(state, status("UU a\0?? b\0 M c\0"));
  expect(during.active).toBe("default");
  expect(new Map(during.assignments).has("b")).toBe(false);
  expect(new Map(during.assignments).get("c")).toBe("default");
  expect(new Map(reconcile(during, status(" M a\0")).assignments).get("a")).toBe("feature");
});

import { fitScale, scales, zoomStep } from "../src/ui/diff/imageScale";
test("Fit preserves small icons and zoom follows the displayed size", () => {
  expect(fitScale(640, 480, 16, 16)).toBe(1);
  const fit = fitScale(656, 496, 1600, 900);
  expect(fit).toBe(0.4);
  expect(scales[zoomStep(fit, 1)]).toBe(0.5);
  expect(scales[zoomStep(fit, -1)]).toBe(0.25);
  expect(scales[zoomStep(1, -1)]).toBe(0.75);
  expect(scales[zoomStep(1, 1)]).toBe(1.5);
});

test("identical image objects decode once while working tree paths stay independent", async () => {
  let calls = 0;
  const git = {
    async mediaInfo() {
      calls++;
      return JSON.stringify({ width: 2, height: 2, base64: "sample" });
    },
  } as unknown as import("../src/git/executor").Git;
  const sides = [
    { label: "old", path: "a.png" },
    { label: "new", path: "b.png" },
  ];
  const preview = await images(
    git,
    sides.map((side) => ({ ...side, oid: "abc" })),
    -1,
  );
  expect(calls).toBe(1);
  expect(preview?.media?.length).toBe(1);
  expect(preview?.media?.[0].label).toBe("new");
  expect(preview?.media?.[0].unchanged).toBe(true);
  await images(git, sides, -1);
  expect(calls).toBe(3);
});

import { Git } from "../src/git/executor";
import { workingChanges, statistics } from "../src/git/changes";
test("refresh reuses only the current HEAD, skips clean scans and leaves write checks independent", async () => {
  const git = new Git(".");
  const calls: string[][] = [];
  git.run = async (args) => {
    calls.push(args);
    return args[0] === "diff" ? "M\0x\0" : "abc\n";
  };
  const fresh = status("?? new\0".repeat(201));
  expect(await workingChanges(git, [], "abc")).toEqual([]);
  expect((await workingChanges(git, fresh, "abc")) === fresh).toBe(true);
  expect((await statistics(git, fresh)) === fresh).toBe(true);
  expect(calls.length).toBe(0);
  const work = status(" M x\0");
  expect((await workingChanges(git, work, "abc"))[0].baseline).toBe("abc");
  expect(calls[0].includes("abc")).toBe(true);
  await workingChanges(git, work, "");
  await workingChanges(git, work);
  expect(calls.map((c) => c[0])).toEqual(["diff", "hash-object", "diff", "rev-parse", "diff"]);
});

import { remoteLink } from "../src/git/remoteLink";
test("remote permalinks discard credentials, encode paths and use host line syntax", () => {
  const sha = "a".repeat(40);
  expect(remoteLink("https://user:secret@github.com/acme/app.git", sha, "a b/例#.ts", 2, 8)).toBe(
    "https://github.com/acme/app/blob/" + sha + "/a%20b/%E4%BE%8B%23.ts#L2-L8",
  );
  expect(remoteLink("git@gitlab.example.com:team/group/app.git", sha, "x", 3, 5)).toBe(
    "https://gitlab.example.com/team/group/app/-/blob/" + sha + "/x#L3-5",
  );
  expect(remoteLink("ssh://git@github.com:22/a/b.git", sha, "x", 1)).toBe(
    "https://github.com/a/b/blob/" + sha + "/x#L1",
  );
  for (const url of ["https://github.com/a/b?token=x", "/local", "git@unknown.example:a/b"])
    expect(remoteLink(url, sha, "x")).toBe(undefined);
});

import { commitWarnings, sensitiveName, sensitiveAddition } from "../src/git/commitWarnings";
test("commit warnings inspect new lines without returning file content", async () => {
  expect(sensitiveName("dir/.env.local")).toBe(true);
  expect(sensitiveName(".env.example")).toBe(false);
  expect(sensitiveAddition("------BEGIN PRIVATE KEY-----\n+clean")).toBe(false);
  expect(sensitiveAddition("+-----BEGIN PRIVATE KEY-----")).toBe(true);
  const sha = "1".repeat(40),
    tree = "2".repeat(40);
  const raw = ":100644 100644 " + sha + " " + tree + " M\0.env\0";
  const git = {
    run: async (args: string[]) =>
      args.includes("--raw")
        ? raw
        : args[0] === "cat-file"
          ? "10485760\n"
          : "+-----BEGIN PRIVATE KEY-----\n+example",
  };
  const result = await commitWarnings(
    git as unknown as import("../src/git/executor").Git,
    sha,
    tree,
    new Map([[".env", true]]),
  );
  expect(result.map((item) => item.reason)).toEqual([
    "Possible private key or token",
    "Unsaved edits excluded",
    "Sensitive file name",
    "Large file (10 MiB+)",
  ]);
  expect(JSON.stringify(result).includes("example")).toBe(false);
});

import { badges, statusSummary } from "../src/repository/repositoryStatus";
test("repository summaries count conflicts once and skip rename sources", () => {
  const s = statusSummary(
    "# branch.head topic\0# branch.ab +3 -2\0" + "2 R. path\0? old\0u UU path\0? new\0",
  );
  expect([s.branch, s.changed, s.ahead, s.behind, s.conflicts].join()).toBe("topic,3,3,2,1");
  expect(badges({ ...s, conflicts: 0, operation: undefined })).toEqual([
    { text: "±3", tone: "modified" },
    { text: "↑3", tone: "positive" },
    { text: "↓2", tone: "negative" },
  ]);
});
