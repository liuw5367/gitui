import { GitFailure, type Git } from "./executor";
import { diffFlags } from "./changes";
import { changedPaths, withStats, type Change } from "./parse";
import type { Part } from "./commitParts";
import { parsePatch } from "./partial";

export interface CommitState {
  head: string;
  branch: string;
  staged: string;
}
export interface CommitPlan {
  files: Change[];
  parts: Map<string, Part>;
  independent: boolean;
  amend: string;
  state: CommitState;
}
export interface ReviewedCommit {
  tree: string;
  state: CommitState;
}
export interface CommitScope {
  base: string;
  tree: string;
  files: Change[];
  excluded: Change[];
  partial: Map<string, string>;
}

// 保留分支引用，即使另一个分支也指向同一提交也要拦截。只读索引相对 HEAD 的模式、路径和完整对象 ID。
export async function commitState(git: Git): Promise<CommitState> {
  async function optional(args: string[]) {
    try {
      return (await git.run(args)).trim();
    } catch (error) {
      if (error instanceof GitFailure && error.code === 1) return "";
      throw error;
    }
  }
  const [head, branch, staged] = await Promise.all([
    optional(["rev-parse", "--verify", "--quiet", "HEAD"]),
    optional(["symbolic-ref", "-q", "HEAD"]),
    git.run([
      "diff",
      "--cached",
      "--raw",
      "--no-abbrev",
      "--no-renames",
      "--no-ext-diff",
      "-z",
      "--",
    ]),
  ]);
  return { head, branch, staged };
}

export function checkState(a: CommitState, b: CommitState) {
  if (a.head !== b.head || a.branch !== b.branch || a.staged !== b.staged)
    throw Error("HEAD or index changed. Refresh and select again.");
}
export function checkTree(expected: string | undefined, actual: string) {
  if (expected && expected !== actual)
    throw Error("Files changed since preview. Review the commit again.");
}

export function partialKind(part: Part) {
  const blocks = parsePatch(part.preview).blocks;
  for (const b of blocks) {
    const edits = b.lines.filter((l) => l.raw[0] === "+" || l.raw[0] === "-");
    const count = edits.filter((l) => part.ids.has(l.id)).length;
    if (count > 0 && count < edits.length) return "Lines";
  }
  return "Hunks";
}

export async function scope(
  git: Git,
  head: string,
  tree: string,
  all: Change[],
  files: Change[],
  parts: Map<string, Part>,
): Promise<CommitScope> {
  const base =
    head || (await git.run(["hash-object", "-t", "tree", "--stdin"], { input: "" })).trim();
  const args = ["diff", ...diffFlags, base, tree];
  const [names, stats] = await Promise.all(
    ["--name-status", "--numstat"].map((flag) => git.run([...args, flag, "-z", "--"])),
  );
  const partial = new Map<string, string>();
  const selected = new Set<string>();
  for (const f of files) {
    const part = parts.get(f.source + ":" + f.path);
    if (part && part.ids.size < part.total) partial.set(f.path, partialKind(part));
    selected.add(f.source + ":" + f.path);
    if (f.oldPath) selected.add(f.source + ":" + f.oldPath);
  }
  // 独立提交与外部暂存重叠时，仅在拟提交内容与索引相同的情况下能到达这里。
  const excluded = all.filter(
    (f) =>
      !selected.has(f.source + ":" + f.path) &&
      !(f.source === "index" && selected.has("work:" + f.path)),
  );
  return { base, tree, files: withStats(changedPaths(names), stats), excluded, partial };
}
