import { checkName } from "./branches";
import { absoluteFolder, hostPath, repositoryKey } from "../platform";
import { Git } from "./executor";

export interface Worktree {
  path: string;
  branch: string;
  head: string;
  main: boolean;
  locked: boolean;
  missing: boolean;
}
export type LinkedAction =
  | { kind: "New worktree"; existing?: boolean; branch?: string }
  | { kind: "Remove worktree"; tree: Worktree }
  | { kind: "Initialize or update"; path: string; oid: string };

export function parseWorktrees(raw: string): Worktree[] {
  const result: Worktree[] = [];
  for (const [index, record] of raw.split("\0\0").entries()) {
    const fields = record.split("\0");
    const value = (key: string) =>
      fields.find((f) => f.startsWith(key + " "))?.slice(key.length + 1) ?? "";
    const path = hostPath(value("worktree"));
    if (!absoluteFolder(path) || fields.includes("bare") || path.includes("\uFFFD")) continue;
    result.push({
      path,
      branch: value("branch").slice("refs/heads/".length),
      head: value("HEAD"),
      main: index === 0,
      locked: fields.includes("locked") || !!value("locked"),
      missing: fields.includes("prunable") || !!value("prunable"),
    });
  }
  return result;
}
export async function worktrees(git: Git) {
  return parseWorktrees(await git.run(["worktree", "list", "--porcelain", "-z"]));
}

export async function submodules(git: Git) {
  if (!(await git.run(["ls-files", "-z", "--", ".gitmodules"]))) return [];
  const links = new Map<string, string>();
  // 只保留索引中模式为 160000 的 Gitlink，冲突阶段没有唯一的目标版本。
  let tail = "";
  await git.run(["ls-files", "--stage", "-z"], {
    chunk(data) {
      const rows = (tail + data).split("\0");
      tail = rows.pop()!;
      for (const row of rows) {
        if (!row.startsWith("160000 ")) continue;
        const tab = row.indexOf("\t");
        const path = row.slice(tab + 1);
        const [, oid, stage] = row.slice(0, tab).split(" ");
        if (tab > 0 && !path.includes("\uFFFD")) links.set(path, stage === "0" ? oid : "");
      }
    },
  });
  return Array.from(links, ([path, oid]) => ({ path, oid }));
}

export async function changeLinked(
  git: Git,
  action: LinkedAction,
  branch: string,
  location: string,
) {
  if (action.kind === "New worktree") {
    if (!absoluteFolder(location)) throw Error("Invalid worktree path or branch");
    await checkName(git, branch);
    if (action.existing) {
      await git.run(["rev-parse", "--verify", "refs/heads/" + branch]);
      await git.run(["worktree", "add", "--", location, branch], { timeout: 120000 });
    } else
      await git.run(["worktree", "add", "-b", branch, "--", location, "HEAD"], { timeout: 120000 });
  } else if (action.kind === "Remove worktree") {
    const old = action.tree;
    const tree = (await worktrees(git)).find((t) => t.path === old.path);
    if (
      !tree ||
      tree.main ||
      repositoryKey(tree.path) === repositoryKey(git.path) ||
      tree.locked ||
      tree.missing ||
      tree.head !== old.head ||
      tree.branch !== old.branch
    )
      throw Error("Worktree changed. Refresh and retry.");
    // Git 的普通删除可能连同忽略文件一起删除，先单独检查目标工作树。
    const target = new Git(tree.path);
    if (
      (await target.run(["rev-parse", "--show-prefix"])).trim() ||
      (await target.run([
        "status",
        "--porcelain",
        "-z",
        "--ignored",
        "--untracked-files=normal",
        "--ignore-submodules=none",
      ]))
    )
      throw Error("Worktree contains local or ignored files.");
    await git.run(["worktree", "remove", "--", tree.path], { timeout: 120000 });
  } else {
    const link = (await submodules(git)).find((m) => m.path === action.path);
    if (!link?.oid || link.oid !== action.oid) throw Error("Submodule changed. Refresh and retry.");
    await git.run(["submodule", "update", "--init", "--checkout", "--", link.path], {
      timeout: 300000,
    });
  }
}
