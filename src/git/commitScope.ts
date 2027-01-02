import { GitFailure, type Git } from "./executor";
import type { Change } from "./parse";
import type { Part } from "./commitParts";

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
