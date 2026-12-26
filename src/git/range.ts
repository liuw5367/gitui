import type { Git } from "./executor";
import { diffFlags } from "./changes";
import { changedPaths, withStats } from "./parse";

// null 明确表示工作树。提交端点固定为完整对象 ID，避免比较期间分支移动。
export type Endpoint = { sha: string; label: string };
export interface Range {
  from: Endpoint | null;
  to: Endpoint | null;
}
export function rangeArgs(range: Range) {
  if (!range.from && !range.to) throw Error("Select a revision");
  const args = ["diff"];
  if (!range.from) args.push("-R");
  for (const end of [range.from, range.to])
    if (end) {
      // 比较只接受 Git 已解析的 SHA-1 或 SHA-256 对象名。
      if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(end.sha)) throw Error("Invalid revision");
      args.push(end.sha);
    }
  return args;
}
export async function rangeDetails(git: Git, range: Range) {
  const args = [...rangeArgs(range), ...diffFlags];
  const [names, stats] = await Promise.all(
    ["--name-status", "--numstat"].map((flag) => git.run([...args, flag, "-z", "--"])),
  );
  const files = withStats(changedPaths(names), stats).map((file) => ({ ...file, range }));
  return { body: "", files };
}
export async function fromBase(git: Git, range: Range) {
  rangeArgs(range);
  if (!range.from || !range.to) throw Error("Select two revisions");
  const bases = (await git.run(["merge-base", "--all", range.from.sha, range.to.sha]))
    .trim()
    .split("\n");
  if (bases.length !== 1 || !bases[0]) throw Error("No unique merge base");
  return { from: { sha: bases[0], label: "Base " + bases[0].slice(0, 8) }, to: range.to };
}
