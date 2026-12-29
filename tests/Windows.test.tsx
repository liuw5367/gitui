import { gitPath } from "../src/platform";
import { test, expect } from "nsh/test";
import { indexArgs } from "../src/git/windowsIndex";
import { windowsCommand } from "../src/windows";
import { parseGit } from "../src/settings/git";

test("Windows host scripts keep repository and file names out of PowerShell syntax", () => {
  const root = "C:/中文 项目/$test; 'example' & [dir]";
  const name = "nested/$(whoami).txt";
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
    expect(() => windowsCommand("removeFile", root, path)).toThrow();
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
