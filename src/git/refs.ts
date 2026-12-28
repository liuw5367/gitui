import { GitFailure, type Git } from "./executor";
export interface Ref {
  worktree?: string;
  remote?: string;
  destination?: string;
  trackingRef?: string;
  oid?: string; // 引用本身的对象 ID，附注标签与剥离后的提交 SHA 不同。
  name: string;
  full: string;
  sha: string;
  current: boolean;
  upstream: string;
  tracking: string;
  /** 引用对象的创建时间，Unix 秒；轻量标签取提交时间，附注标签取标签时间。 */
  time: number;
  kind: "Local" | "Remotes" | "Tags";
}
export function trackingCounts(tracking: string) {
  // Git 的 upstream:track 输出用 ahead N 和 behind N 表示双方独有提交数。
  const ahead = tracking.match(/ahead (\d+)/)?.[1];
  // 跟踪分支不存在时输出 gone，此时没有 ahead 或 behind 数量。
  const behind = tracking.match(/behind (\d+)/)?.[1];
  return { ahead, behind };
}
export async function references(git: Git) {
  const data = await git.run([
    "for-each-ref",
    "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(HEAD)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(symref)%00%(objecttype)%00%(*objecttype)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)%00%(creatordate:unix)%00%(worktreepath)",
    "refs/heads",
    "refs/remotes",
    "refs/tags",
  ]);
  const refs: Ref[] = [];
  for (const line of data.split("\n")) {
    const [
      full,
      id,
      peeled,
      head,
      upstream,
      tracking,
      sym,
      type,
      targetType,
      remote,
      destination,
      trackingRef,
      created,
      worktree,
    ] = line.split("\0");
    if (!full || sym || (targetType || type) !== "commit") continue;
    const kind = full.startsWith("refs/heads/")
      ? "Local"
      : full.startsWith("refs/remotes/")
        ? "Remotes"
        : "Tags";
    refs.push({
      remote,
      destination,
      trackingRef,
      full,
      kind,
      name: full.split("/").slice(2).join("/"),
      sha: peeled || id,
      oid: id,
      current: head === "*",
      upstream,
      tracking,
      worktree,
      time: Number(created) || 0,
    });
  }
  const active = refs.find((r) => r.current);
  if (active) return { refs, head: active.name, sha: active.sha };
  try {
    const branch = await git.run(["symbolic-ref", "--short", "-q", "HEAD"]);
    return { refs, head: branch.trim() + " · no commits" };
  } catch (e) {
    if (!(e instanceof GitFailure) || e.code !== 1) throw e;
    return { refs, head: "Detached", sha: (await git.run(["rev-parse", "HEAD"])).trim() };
  }
}

// Git 的次排序键在前。完整引用名同时间先排 heads，再排 remotes。
export async function containingBranches(git: Git, sha: string) {
  const data = await git.run([
    "for-each-ref",
    "--contains=" + sha,
    "--sort=refname",
    "--sort=-committerdate",
    "--format=%(refname)%00%(symref)",
    "refs/heads",
    "refs/remotes",
  ]);
  return data.split("\n").flatMap((line) => {
    const [full, sym] = line.split("\0");
    return full && !sym ? [full] : [];
  });
}
