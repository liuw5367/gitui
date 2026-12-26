import { expect, test } from "nsh/test";
import { openDocument, type Document } from "../src/git/editor";
import { Git } from "../src/git/executor";
import { saveDraftFiles } from "../src/repository/draftGuard";

function stubDisk(files: Map<string, string>) {
  const git = new Git(".");
  const writes: string[] = [];
  git.run = async (args) => {
    if (args[0] === "ls-files") return "100644 oid 0\t" + args.at(-1) + "\0";
    if (args[0] === "diff") {
      const path = args.at(-1)!;
      return (
        "diff --git a/" +
        path +
        " b/" +
        path +
        "\nnew file mode 100644\nindex 000..aaa\n--- /dev/null\n+++ b/" +
        path +
        "\n@@ -0,0 +1 @@\n+" +
        files.get(path) +
        "\n"
      );
    }
    writes.push(args.join(" "));
    return "";
  };
  return { git, writes };
}

// Workbench.write 吞掉异常并写入错误日志，这里照此行为验证上层能感知失败并停止。
function stubWorkbench(git: Git, fileDrafts: Map<string, { original: Document; text: string }>) {
  return {
    fileDrafts,
    write: async (_label: string, run: (g: Git) => Promise<void>) => {
      try {
        await run(git);
      } catch {
        // 由 saveDraftFiles 捕获具体错误。
      }
    },
  };
}

test("saveDraftFiles saves every draft and clears the map", async () => {
  const files = new Map([
    ["a.txt", "base-a"],
    ["b.txt", "base-b"],
  ]);
  const { git, writes } = stubDisk(files);
  const fileDrafts = new Map([
    ["a.txt", { original: await openDocument(git, "a.txt"), text: "new-a" }],
    ["b.txt", { original: await openDocument(git, "b.txt"), text: "new-b" }],
  ]);
  const w = stubWorkbench(git, fileDrafts);
  let batches = 0;
  await saveDraftFiles({
    fileDrafts,
    write: async (label, run) => {
      batches++;
      await w.write(label, async (g) => {
        await run(g);
      });
    },
  });
  expect(batches).toBe(1);
  expect(fileDrafts.size).toBe(0);
  expect(writes).toEqual([
    "apply --whitespace=nowarn --check",
    "apply --whitespace=nowarn",
    "apply --whitespace=nowarn --check",
    "apply --whitespace=nowarn",
  ]);
});

test("saveDraftFiles stops on a stale draft and keeps remaining drafts", async () => {
  const files = new Map([
    ["a.txt", "base-a"],
    ["b.txt", "base-b"],
  ]);
  const { git, writes } = stubDisk(files);
  const fileDrafts = new Map([
    ["a.txt", { original: await openDocument(git, "a.txt"), text: "new-a" }],
    ["b.txt", { original: await openDocument(git, "b.txt"), text: "new-b" }],
  ]);
  files.set("b.txt", "external-b");
  await expect(saveDraftFiles(stubWorkbench(git, fileDrafts))).rejects.toThrow(
    "File changed on disk",
  );
  expect([...fileDrafts.keys()]).toEqual(["b.txt"]);
  expect(writes).toEqual(["apply --whitespace=nowarn --check", "apply --whitespace=nowarn"]);
});

test("saveDraftFiles limits writes to the requested paths", async () => {
  const files = new Map([
    ["a.txt", "base-a"],
    ["b.txt", "base-b"],
  ]);
  const { git, writes } = stubDisk(files);
  const fileDrafts = new Map([
    ["a.txt", { original: await openDocument(git, "a.txt"), text: "new-a" }],
    ["b.txt", { original: await openDocument(git, "b.txt"), text: "new-b" }],
  ]);
  await saveDraftFiles(stubWorkbench(git, fileDrafts), ["b.txt", "missing.txt"]);
  expect([...fileDrafts.keys()]).toEqual(["a.txt"]);
  expect(writes).toEqual(["apply --whitespace=nowarn --check", "apply --whitespace=nowarn"]);
});
