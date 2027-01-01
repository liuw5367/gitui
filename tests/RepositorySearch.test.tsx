import { test, expect } from "nsh/test";
import type { Git } from "../src/git/executor";
import { searchRepository } from "../src/git/search";

test("grep context preserves byte columns and separates overlapping hits, groups and paths", async () => {
  const file = "src/a\nb.ts";
  const row = (line: number, text: string, column?: number, path = file) =>
    [path, String(line), ...(column ? [String(column)] : []), text].join("\0") + "\n";
  const output =
    row(1, "first") +
    row(2, "中X", 4) +
    row(3, "X", 1) +
    row(4, "") +
    row(5, "end") +
    "--\n" +
    row(20, "X", 1) +
    "--\n" +
    row(1, "X", 1, "b.ts");
  const git = {
    run: async (args: string[], options: { chunk: (data: string) => void }) => {
      expect(args).toContain("-C2");
      for (const char of output) options.chunk(char);
      return "";
    },
  } as unknown as Git;
  const { hits } = await searchRepository(git, {
    query: "X",
    folder: "",
    extension: "ts",
    matchCase: false,
    untracked: false,
    word: false,
  });
  expect(hits.map((h) => h.path)).toEqual([file, file, file, "b.ts"]);
  expect(hits.map((h) => h.context.map((r) => r.line))).toEqual([
    [1, 2, 3, 4],
    [1, 2, 3, 4, 5],
    [20],
    [1],
  ]);
  expect(hits[0].column).toBe(1);
  expect(hits[0].match).toBe("X");
});
