import { diffFlags } from "./changes";
import type { Git } from "./executor";
import { shortSha, changedPaths, withStats, type Commit } from "./parse";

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

// 独立读取每个提交，避免把未勾选的中间提交混入结果；串行限制同时运行的 Git 数量。
export async function combined(git: Git, selected: Commit[], compare:boolean) {
  const groups = [];
  const commits = compare ? [{...selected[0],parents:[selected[1].sha]}] : selected;
  for (const c of commits) {
    const {files} = await details(git,c);
    groups.push({title:shortSha(c.sha)+" · "+c.title, files:files.map(f => ({...f,revision:c}))});
  }
  return {body:"",files:groups.flatMap(g => g.files),groups};
}
