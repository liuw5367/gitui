import { expect, test } from "nsh/test";
import { conflictPreview, resolveFile } from "../src/git/conflicts";
import { Git } from "../src/git/executor";

test("changed conflict, working file and renamed source stop before any write", async () => {
  const git = new Git(".");
  let working = "before",
    head = "current",
    blob = "topic";
  const writes: string[] = [];
  git.run = async (args, opts) => {
    switch (args[0]) {
      case "ls-files":
        return "100644 ours 2\tf\0" + "100644 " + blob + " 3\tf\0";
      case "rev-parse":
        return args[1] === "HEAD" ? head : "target";
      case "diff":
        opts?.chunk?.("index ours.." + working + " 100644\n--- a/f\n");
        return "";
      case "cat-file":
        return args[1] === "-s" ? "1" : "x";
      case "ls-tree":
        return "100644 blob other\tf\0";
      default:
        writes.push(args[0]);
        return "";
    }
  };
  const { conflict } = await conflictPreview(git, { path: "f", status: "U", source: "conflict" });
  working = "edited";
  await expect(resolveFile(git, conflict, "Mark resolved")).rejects.toThrow();
  working = "before";
  head = "moved";
  await expect(resolveFile(git, conflict, "Accept Yours")).rejects.toThrow();
  head = "current";
  blob = "changed";
  await expect(resolveFile(git, conflict, "Mark resolved")).rejects.toThrow();
  blob = "topic";
  await expect(resolveFile(git, conflict, "Accept Theirs")).rejects.toThrow();
  expect(writes).toEqual([]);
});

import { applyBlocks } from "../src/git/conflicts";
import { loadConflictSources, sourceBranch } from "../src/git/conflictSources";
import type { Ref } from "../src/git/refs";

test("stale working text or incomplete choices prevent writing a merge result", async () => {
  const git = new Git(".");
  let text = "current";
  const writes: string[] = [];
  git.run = async (args) => {
    switch (args[0]) {
      case "ls-files":
        return "100644 ours 2\tf\0" + "100644 incoming 3\tf\0";
      case "rev-parse":
        return args[1] === "HEAD" ? "head" : "target";
      case "cat-file":
        return args[1] === "-s" ? "1" : "x";
      case "diff":
        return args[1] === "--no-index"
          ? "diff --git a/f b/f\nnew file mode 100644\n--- /dev/null\n+++ b/f\n@@ -0,0 +1,5 @@\n+<<<<<<< HEAD\n+" +
              text +
              "\n+=======\n+other\n+>>>>>>> incoming\n"
          : "";
      default:
        writes.push(args[0]);
        return "";
    }
  };
  const { conflict } = await conflictPreview(git, { path: "f", status: "U", source: "conflict" });
  expect(conflict.merge?.blocks.length).toBe(1);
  await expect(applyBlocks(git, conflict, [])).rejects.toThrow();
  text = "edited";
  await expect(applyBlocks(git, conflict, ["Right"])).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("conflict sources resolve branches conservatively and include merge base", async () => {
  const refs = [
    { sha: "head", name: "main", kind: "Local", current: true },
    { sha: "head", name: "origin/main", kind: "Remotes", current: false },
    { sha: "target", name: "topic", kind: "Local", current: false },
    { sha: "base", name: "v1", kind: "Tags", current: false },
    { sha: "other", name: "unrelated", kind: "Local", current: false },
  ] as Ref[];
  expect(sourceBranch("head", refs)).toBe("main");
  expect(sourceBranch("target", refs)).toBe("topic");
  expect(sourceBranch("base", refs)).toBe("v1");
  expect(sourceBranch("unknown", refs)).toBe(undefined);
  const git = new Git(".");
  const reads: string[] = [];
  git.run = async (args) => {
    reads.push(args.join(" "));
    if (args[0] === "merge-base") return "base\n";
    if (args[0] === "log") return args.at(-1) + " subject\n";
    throw Error("unexpected command");
  };
  const data = await loadConflictSources(
    git,
    { kind: "Merge", head: "head", target: "target" },
    refs,
  );
  expect(data.head).toEqual({ sha: "head", branch: "main", subject: "head subject" });
  expect(data.target).toEqual({ sha: "target", branch: "topic", subject: "target subject" });
  expect(data.base).toEqual({ sha: "base", branch: "v1", subject: "base subject" });
  expect(reads.includes("merge-base head target")).toBe(true);
});
