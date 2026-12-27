import { selectionIssue, saveSelectedStash } from "../src/git/selectedStash";
import { test, expect } from "nsh/test";
import { Git, GitFailure } from "../src/git/executor";
import { formatStashTime, popStash, stashMessage } from "../src/git/stash";

test("pop applies the selected object and never drops a replaced or failed stash", async () => {
  for (const mode of ["before", "after", "failure", "ok"]) {
    const git = new Git(".");
    const calls: string[] = [];
    git.run = async (args) => {
      if (args[0] === "rev-parse") throw new GitFailure("rev-parse", 1, "");
      if (args[0] === "status") return "";
      if (args[1] === "list")
        return (
          (mode === "before" || (mode === "after" && calls.length) ? "another" : "saved") +
          "\0title"
        );
      calls.push(args.join(" "));
      if (mode === "failure") throw Error("Apply conflict");
      return "";
    };
    const run = popStash(git, { oid: "saved", title: "title" });
    if (mode === "ok") await run;
    else await expect(run).rejects.toThrow();
    expect(calls).toEqual(
      mode === "before"
        ? []
        : ["stash apply --index saved", ...(mode === "ok" ? ["stash drop stash@{0}"] : [])],
    );
  }
});

test("stash messages keep manual names clean and format automatic timestamps", () => {
  const at = new Date(2026, 11, 12, 12, 12, 12).getTime();
  expect(formatStashTime(at)).toBe("2026-12-12 12:12:12");
  expect(stashMessage("Manual · 123", at)).toBe("Manual · 123");
  expect(stashMessage("Manual", at)).toBe("Manual");
  expect(stashMessage("Auto · Merge · 12345678", at)).toBe(
    "Auto · Merge · 12345678 · 2026-12-12 12:12:12",
  );
});

test("selected stash checks exact index paths and requires whole-file consent", async () => {
  const state = { head: "head", branch: "main", staged: ":100644 100644 old new M\0file*\0" };
  const file = { source: "work" as const, path: "file*", status: "M" };
  expect(selectionIssue([file], state)).toBe("");
  expect(selectionIssue([{ ...file, path: "file2" }], state)).toBe(
    "Unstage changes outside the selection before stashing.",
  );
  expect(selectionIssue([file], { ...state, staged: ":100644 160000 old new M\0file*\0" })).toBe(
    "Submodules are not supported.",
  );
  const git = new Git(".");
  const calls: string[] = [];
  git.run = async (args) => {
    calls.push(args.join(" "));
    return "";
  };
  await expect(
    saveSelectedStash(git, { files: [file], state, whole: [file.path] }, "Manual", false, false),
  ).rejects.toThrow();
  await expect(
    saveSelectedStash(
      git,
      { files: [{ ...file, source: "untracked" }], state, whole: [] },
      "Manual",
      false,
      true,
    ),
  ).rejects.toThrow();
  expect(calls).toEqual([]);
});
