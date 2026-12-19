import { diffFlags } from "./changes";
import type { Git } from "./executor";
import { changedPaths, withStats, type Commit } from "./parse";

export function comparison(c: Commit) {
  return c.parents.length ? ["diff", c.parents[0], c.sha] :
    ["diff-tree", "--root", "-r", "--no-commit-id", c.sha];
}

export async function details(git: Git, c: Commit) {
  const base = [...comparison(c), ...diffFlags];
  const [body, names, stats] = await Promise.all([
    git.run(["log","-1","--no-show-signature","--format=%b",c.sha,"--"], {limit:1024*1024}),
    git.run([...base,"--name-status","-z","--"]),
    git.run([...base,"--numstat","-z","--"]),
  ]);
  return { body:body.trimEnd(), files:withStats(changedPaths(names),stats) };
}
