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
