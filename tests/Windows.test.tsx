import { windowsExport, windowsImage } from "../src/git/windowsMedia";
import { gitPath } from "../src/platform";
import { test, expect } from "nsh/test";
import { indexArgs } from "../src/git/windowsIndex";
import { windowsCommand, windowsFileCommand, checkWindowsName } from "../src/windows";
import { parseGit } from "../src/settings/git";

test("Windows host scripts keep repository and file names out of PowerShell syntax", () => {
  const root = "C:/中文 项目/$test; 'example' & [dir]";
  const name = "nested/$(whoami).txt";
  const reveal = windowsCommand("reveal", root + "/" + name);
  expect(reveal).toContain("Test-Path -LiteralPath $root");
  expect(reveal).toContain("/select, ");
  expect(reveal.includes("whoami")).toBe(false);
  const command = windowsCommand("size", root, name);
  expect(command.includes("whoami")).toBe(false);
  expect(command.includes("example")).toBe(false);
  expect(command.includes("20013,25991")).toBe(true);
  expect(windowsCommand("scan", "//server/share")).toContain("ReparsePoint");
  for (const path of [
    "",
    "../a",
    ".GiT/config",
    "a/..",
    "a\\b",
    "a:b",
    "a.",
    "a ",
    "/file",
    "a//b",
  ])
    expect(() =>
      windowsFileCommand(root, path, false, { action: "Move to Trash…", stamp: "before", to: "" }),
    ).toThrow();
  expect(() => windowsCommand("scan", "C:relative")).toThrow();
});

test("temporary Git index keeps user arguments separate from the alias", () => {
  const index = "C:/a $x/.git/temp";
  const args = ["-C", "C:/a $x", "add", "--", "$(whoami) & [x]"];
  const call = indexArgs("git", index, ...args);
  expect(call.slice(3)).toEqual([index, ...args]);
  expect(call[1].includes("whoami")).toBe(false);
  expect(parseGit({ staging: false }).staging).toBe(false);
  expect(parseGit({ staging: true }).staging).toBe(true);
});

test("Git host paths strip only the platform line ending", () => {
  expect(gitPath("C:\\项目\\.git\r\n", true)).toBe("C:/项目/.git");
  expect(gitPath("/repo/name \r\n", false)).toBe("/repo/name \r");
});

test("Windows file operations protect the parent and keep names and stamps out of scripts", () => {
  for (const name of [
    "NUL.txt",
    "con",
    "Lpt1.log",
    "COM¹",
    "file.",
    "a:b",
    "a/b",
    "a\\b",
    ".git",
    "bad\nname",
  ])
    expect(() => checkWindowsName(name)).toThrow();
  const root = "C:/项目";
  const stamp = "test-stamp";
  const change = { action: "Rename…" as const, stamp, to: "dir/$(whoami).txt" };
  const script = windowsFileCommand(root, "dir/file", false, change);
  expect(script.includes(stamp)).toBe(false);
  expect(script.includes("whoami")).toBe(false);
  expect(() =>
    windowsFileCommand(root, "dir/file", false, { ...change, to: "other/file" }),
  ).toThrow();
  expect(() => windowsFileCommand(root, "", true, { ...change, to: "file" })).toThrow();
  expect(() => windowsFileCommand(root, "dir/file", false, { ...change, stamp: "" })).toThrow();
  expect(
    windowsFileCommand(root, "", true, { action: "New File…", stamp, to: "new.txt" }),
  ).toContain("CreateNew");
});

test("Windows recycling requires an inspected local item and never invokes permanent deletion", () => {
  const change = { action: "Move to Trash…" as const, stamp: "before", to: "" };
  for (const folder of [true, false]) {
    const command = windowsFileCommand("C:/repo", "sample", folder, change);
    expect(command).toContain("PreDeleteItem");
    expect(command).toContain("TSF_DELETE_RECYCLE_IF_POSSIBLE");
    expect(command.includes("::Delete(")).toBe(false);
    expect(command.includes("Remove-Item")).toBe(false);
  }
  expect(() => windowsFileCommand("C:/repo", "", true, change)).toThrow();
  expect(() => windowsFileCommand("//server/share", "a", false, change)).toThrow();
  expect(() => windowsFileCommand("C:/repo", "a", false, { ...change, stamp: "" })).toThrow();
});

test("Windows external actions reject executable associations and links by name", () => {
  for (const action of ["open", "chooseApp"] as const) {
    for (const path of [
      "a.cmd",
      "image.png.exe",
      "foo.js",
      "x.LNK",
      "a.url",
      "a.ps1",
      "a.bat",
      "a.txt:run.txt",
      "../x.txt",
      "",
    ])
      expect(() => windowsCommand(action, "C:/repo", path)).toThrow();
    for (const path of ["a.PDF", "nested/test [1].md", "$(whoami).png"])
      expect(windowsCommand(action, "C:/repo", path)).toContain("ReparsePoint");
  }
});

test("Windows preview separates disk and object sources and keeps rendering limits", () => {
  const oid = "a".repeat(40);
  const disk = windowsImage("C:/repo", "a.png", "", "fit");
  expect(disk).toContain("OpenRead");
  expect(disk).toContain("$limit = 1024");
  const pair = windowsImage("C:/repo", "a.png", oid, "pair");
  expect(pair).toContain("cat-file blob " + oid);
  expect(pair).toContain("$limit = 512");
  expect(pair.includes("OpenRead")).toBe(false);
  expect(pair).toContain("12000000");
  expect(pair).toContain("4MB");
  expect(pair).toContain("8MB");
  expect(() => windowsImage("C:/repo", "a.png", "HEAD:x", "image")).toThrow();
});

test("Windows binary export uses raw bytes, unique output and protected destinations", () => {
  const oid = "a".repeat(64);
  const save = (dest: string) => windowsExport("C:/repo", oid, "file.bin", dest);
  for (const dest of ["C:\\中文\\$(whoami).bin", "//server/share/a.bin"]) {
    const command = save(dest);
    expect(command.includes("whoami")).toBe(false);
    expect(command).toContain("StandardOutput.BaseStream.CopyTo");
    expect(command).toContain("CreateNew");
    expect(command).toContain("[IO.File]::Move");
  }
  for (const dest of [
    "a.bin",
    "C:relative",
    "C:/.GiT/config",
    "C:/folder/../file",
    "C:/file:stream",
    "C:/NUL.bin",
    "//server/share",
    "C:/dir/",
  ])
    expect(() => save(dest)).toThrow();
  expect(() => windowsExport("C:/repo", "HEAD", "a.png", "")).toThrow();
  expect(save("")).toContain("ReadOnly");
});

import { validateWindowsTools, windowsToolPath } from "../src/settings/windowsTools";
import { windowsArg, windowsGit } from "../src/git/windowsGit";
import { system } from "../src/settings/tools";
test("Windows custom tools require the intended programs and reject path lists", () => {
  validateWindowsTools({
    git: "C:\\Program Files\\Git\\cmd\\git.exe",
    node: "D:/中文/node.exe",
    npx: "//server/share/npx.cmd",
  });
  for (const git of [
    "git.exe",
    "C:git.exe",
    "C:/some.exe",
    "C:/x;D:/git.exe",
    "C:/x/../git.exe",
    "C:/x\ngit.exe",
    "C:/aux/git.exe",
  ])
    expect(() => validateWindowsTools({ ...system, git })).toThrow();
  expect(() => validateWindowsTools({ ...system, npx: "C:/node/npx.ps1" })).toThrow();
});
test("Windows Git keeps arguments separate from PowerShell and preserves quoting", () => {
  expect(windowsArg("")).toBe('""');
  expect(windowsArg("a b")).toBe('"a b"');
  expect(windowsArg("C:\\")).toBe('"C:\\\\"');
  expect(windowsArg('a"b')).toBe('"a\\"b"');
  const launch = windowsGit(
    "C:/工具/git.exe",
    ["-C", "C:/repo", "add", "--", "$(whoami)"],
    "D:/index",
  );
  expect(launch.args.join("").includes("whoami")).toBe(false);
  expect(JSON.parse(launch.header).indexFile).toBe("D:/index");
  expect(JSON.parse(launch.header).args).toContain('"$(whoami)"');
});
test("Windows hook PATH keeps custom directory order and ignores casing duplicates", () => {
  const path = windowsToolPath({
    git: "C:/Git Tools/git.exe",
    node: "D:/Node/node.exe",
    npx: "d:\\node\\npx.cmd",
  });
  expect(path).toBe("C:\\Git Tools;D:\\Node");
  expect(windowsToolPath({ ...system, node: "D:/node.exe" })).toBe("D:\\");
  const call = windowsGit("C:/Git Tools/git.exe", ["commit"], undefined, path);
  expect(JSON.parse(call.header).path).toBe(path);
  expect(call.args.join(" ")).toContain("$env:Path");
});

import { windowsPromptHelper } from "../src/git/windowsPrompt";
test("Windows remote operations disable terminal fallback and only answer helper get", () => {
  const launch = windowsGit(
    "C:/Git/git.exe",
    ["-c", "credential.helper=" + windowsPromptHelper, "fetch"],
    undefined,
    "",
    true,
  );
  expect(JSON.parse(launch.header).remote).toBe(true);
  expect(JSON.parse(launch.header).args).toContain("credential.helper=");
  expect(launch.args.join(" ")).toContain("GIT_TERMINAL_PROMPT");
  expect(windowsPromptHelper).toContain('test "$1" = get || return 0');
  expect(windowsPromptHelper).toContain("UseSystemPasswordChar=$true");
  expect(windowsPromptHelper).toContain("quit=true");
  expect(windowsPromptHelper).toContain("90000");
});

import { scanPath, restoreScans, uniqueFolders } from "../src/settings/scan";
test("scan roots preserve drive and share boundaries and deduplicate Windows folders", () => {
  expect(scanPath("D:\\", true)).toBe("D:/");
  expect(scanPath("D:", true)).toBe("D:");
  expect(scanPath("\\\\host\\share\\", true)).toBe("//host/share");
  expect(scanPath("/", false)).toBe("/");
  expect(uniqueFolders(["D:/Repo/", "d:\\repo", "D:/repo2"], true)).toEqual([
    "D:/Repo",
    "D:/repo2",
  ]);
  expect(uniqueFolders(["/Foo", "/foo"], false)).toEqual(["/Foo", "/foo"]);
});
test("saved scans and legacy results remain attached to the correct Windows folder", () => {
  const result = restoreScans(
    {
      roots: ["D:/", "d:/Projects/", "D:\\projects", "//host/share"],
      repositories: [
        "d:/projectSibling/test",
        "D:/PROJECTS/one",
        "D:/projects2/other",
        "//host/share2/other",
      ],
      scanResults: { "D:\\Projects\\": ["D:/Projects/one", "d:/projects/one"] },
    },
    true,
  );
  expect(result.folders).toEqual([
    { path: "D:/", found: ["d:/projectSibling/test", "D:/projects2/other"] },
    { path: "d:/Projects", found: ["D:/Projects/one"] },
    { path: "//host/share", found: [] },
  ]);
  expect(result.unassigned).toEqual(["//host/share2/other"]);
});
