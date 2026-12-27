import { test, expect } from "nsh/test";
import { parseWorktrees, submodules, changeLinked } from "../src/git/linked";
import { Git } from "../src/git/executor";

test("worktree records preserve paths, detached HEAD and protection flags", () => {
  const trees = parseWorktrees(
    "worktree /a b\0HEAD 123\0branch refs/heads/feature/x\0\0worktree /a\nb\0HEAD 456\0detached\0locked reason\0\0worktree /gone\0prunable missing\0\0",
  );
  expect(trees[0].branch).toBe("feature/x");
  expect(trees[0].main).toBe(true);
  expect(trees[1].path).toBe("/a\nb");
  expect(trees[1].locked).toBe(true);
  expect(trees[1].branch).toBe("");
  expect(trees[2].missing).toBe(true);
});

test("stream gitlinks across chunks and reject stale update targets", async () => {
  const git = {
    run: async (args: string[], options?: { chunk: (v: string) => void }) => {
      if (!options) return ".gitmodules\0";
      options.chunk("100644 aaa 0\tfile\0" + "16");
      options.chunk(
        "0000 abc 0\tlib x\0" + "160000 def 2\tconflict\0" + "160000 ghi 3\tconflict\0",
      );
      return "";
    },
  } as unknown as Git;
  expect(await submodules(git)).toEqual([
    { path: "lib x", oid: "abc" },
    { path: "conflict", oid: "" },
  ]);
  await expect(
    changeLinked(git, { kind: "Initialize or update", path: "lib x", oid: "old" }, "", ""),
  ).rejects.toThrow("Submodule changed");
});

test("read sessions cannot remove worktrees or update submodules", async () => {
  const git = new Git("/tmp");
  for (const args of [
    ["worktree", "remove", "--", "/tmp/missing"],
    ["submodule", "update", "--init", "--checkout", "--", "missing"],
  ])
    await expect(git.run(args)).rejects.toThrow("Unavailable Git operation");
});
