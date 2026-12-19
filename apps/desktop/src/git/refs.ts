import { shortSha } from "./parse";
import { GitFailure, type Git } from "./executor";
export interface Ref {
  name: string; full: string; sha: string; current: boolean; upstream: string; tracking: string;
  kind: "Local" | "Remotes" | "Tags";
}
export async function references(git: Git) {
  const data = await git.run(["for-each-ref",
    "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(HEAD)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(symref)%00%(objecttype)%00%(*objecttype)",
    "refs/heads","refs/remotes","refs/tags"]);
  const refs: Ref[] = [];
  for (const line of data.split("\n")) {
    const [full,id,peeled,head,upstream,tracking,sym,type,targetType] = line.split("\0");
    if (!full || sym || (targetType || type) !== "commit") continue;
    const kind = full.startsWith("refs/heads/") ? "Local" : full.startsWith("refs/remotes/") ? "Remotes" : "Tags";
    refs.push({ full, kind, name:full.split("/").slice(2).join("/"), sha:peeled || id,
      current:head === "*", upstream, tracking });
  }
  const active = refs.find(r => r.current);
  if (active) return { refs, head:active.name };
  try {
    const branch = await git.run(["symbolic-ref","--short","-q","HEAD"]);
    return { refs, head:branch.trim() + " · no commits" };
  } catch (e) {
    if (!(e instanceof GitFailure) || e.code !== 1) throw e;
    return { refs, head:"Detached · " + shortSha((await git.run(["rev-parse","HEAD"])).trim()) };
  }
}
