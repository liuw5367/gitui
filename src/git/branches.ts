import { hasStaged, withStash } from "./stash";
import { pending } from "./operation";
import { changes } from "./changes";
import type { Commit } from "./parse";
import { checkRestore } from "./recovery";
import { GitFailure, type Git } from "./executor";
import { references, type Ref } from "./refs";

export interface Base {
  head: string;
  sha: string;
  ref?: Ref;
}
export type Target =
  | Ref
  | { kind: "Commit"; name: string; sha: string; current: false; commit?: Commit };
export const resetModes = [
  {
    action: "Reset soft",
    label: "Soft: Keep staged and working changes",
    description: "Move the current branch; keep the index and working tree unchanged.",
  },
  {
    action: "Reset mixed",
    label: "Mixed: Unstage changes, keep working files",
    description: "Move the current branch and reset the index; keep working files.",
  },
  {
    action: "Reset hard",
    label: "Hard: Discard staged and working changes",
    description:
      "Overwrite the index and working tree. Untracked files in the way may also be deleted.",
  },
] as const;
export type Action =
  | (typeof resetModes)[number]["action"]
  | "Revert"
  | "Tag"
  | "Switch"
  | "Track"
  | "Create"
  | "Rename"
  | "Delete"
  | "Detach"
  | "Merge"
  | "Rebase"
  | "Cherry-pick"
  | "Push ref"
  | "Delete tag"
  | "Delete remote branch";
export interface Request extends Base {
  action: Action;
  target: Target;
  commits?: Commit[];
  mainline?: number;
  initialName?: string;
  switchAfterCreate?: boolean;
  tagMessage?: string;
  confirmDelete?: boolean;
  forceDelete?: boolean;
  removeRemote?: boolean;
}

// 只有合并检查未通过时才允许用户再次确认强制删除。
export class BranchNeedsForce extends Error {}

export async function verify(git: Git, request: Base) {
  if (await pending(git)) throw Error("Finish or abort the current operation first.");
  const now = await references(git);
  const branch = now.refs.find((r) => r.current);
  if (
    now.head !== request.head ||
    (now.sha ?? "") !== request.sha ||
    branch?.full !== request.ref?.full
  )
    throw Error("Current branch changed. Review and retry.");
  return now;
}

export async function branchAction(
  git: Git,
  request: Request,
  name: string,
  autoStash = false,
): Promise<unknown> {
  const now = await verify(git, request);
  const { target, action } = request;
  if (
    target.kind !== "Commit" &&
    !now.refs.some((r) => r.full === target.full && r.oid === target.oid && r.sha === target.sha)
  )
    throw Error("Target moved. Refresh and retry.");
  if (action === "Delete tag" && target.kind === "Tags" && target.oid)
    return git.run(["update-ref", "-d", target.full, target.oid]);
  if (action === "Tag") {
    if (target.kind !== "Commit" || !name || name.startsWith("-")) throw Error("Invalid tag name");
    await git.run(["check-ref-format", "refs/tags/" + name]);
    return git.run([
      "tag",
      "--no-sign",
      ...(request.tagMessage ? ["-a", "-m", request.tagMessage] : []),
      "--",
      name,
      target.sha,
    ]);
  }
  if (
    autoStash &&
    (["Switch", "Track", "Detach", "Cherry-pick"].includes(action) ||
      (action === "Create" && request.switchAfterCreate))
  ) {
    if (action === "Track" || action === "Create") await checkName(git, name);
    return withStash(git, action, () => branchAction(git, request, name, false));
  }
  const reset = resetModes.find((mode) => mode.action === action);
  if (reset || action === "Revert") {
    if (!request.ref || target.kind !== "Commit")
      throw Error("Select a commit and check out a local branch first.");
    const files = await changes(git);
    if (files.some((f) => f.source === "conflict")) throw Error("Resolve conflicts first.");
    if (reset) {
      if (action === "Reset hard" && !request.confirmDelete)
        throw Error("Confirm hard reset first.");
      return git.run(["reset", "--" + reset.action.slice(6), target.sha, "--"]);
    }
    const commit = request.commits?.find((c) => c.sha === target.sha);
    const mainline = request.mainline ?? 0;
    if (!commit || (commit.parents.length > 1 && !commit.parents[mainline - 1]))
      throw Error("Choose a mainline parent for the merge commit.");
    return git.run(
      [
        "revert",
        "--no-edit",
        ...(commit.parents.length > 1 ? ["-m", String(mainline)] : []),
        "--",
        target.sha,
      ],
      { timeout: 120000 },
    );
  }
  if (action === "Cherry-pick") {
    const commits = request.commits ?? [];
    if (!commits.length || !request.ref || target.kind !== "Commit")
      throw Error("Select commits and a local branch first");
    const mainline = request.mainline ?? 0;
    const merge = commits.find((c) => c.parents.length > 1);
    if (merge && (commits.length !== 1 || !merge.parents[mainline - 1]))
      throw Error("Pick merge commits separately and select a mainline parent");
    if ((await changes(git)).some((f) => f.source !== "untracked"))
      throw Error("Commit or stash tracked edits first");
    return git.run(
      [
        "cherry-pick",
        ...(merge ? ["-m", String(mainline)] : []),
        "--",
        ...commits.map((c) => c.sha),
      ],
      { timeout: 120000 },
    );
  }
  if (action === "Merge" || action === "Rebase") {
    if (!request.ref || target.current) throw Error("Choose another branch and attach HEAD first");
    if (autoStash && (await hasStaged(git)))
      return withStash(git, action, () => branchAction(git, request, name));
    const strategy = autoStash ? "--autostash" : "--no-autostash";
    await git.run(
      action === "Merge"
        ? ["merge", "--no-edit", strategy, "--", target.sha]
        : ["rebase", strategy, target.sha],
      { timeout: 120000 },
    );
    await checkRestore(git);
    return;
  }
  if (action === "Detach" && (target.kind === "Commit" || target.kind === "Tags"))
    return git.run(["switch", "--detach", "--", target.sha]);
  if (action === "Create") {
    await checkName(git, name);
    return git.run(
      request.switchAfterCreate
        ? ["switch", "-c", name, "--", target.sha]
        : ["branch", "--", name, target.sha],
    );
  }
  if (action === "Rename" && target.kind === "Local") {
    await checkName(git, name);
    return git.run(["branch", "-m", "--", target.name, name]);
  }
  if (action === "Delete" && target.kind === "Local" && !target.current && request.confirmDelete) {
    if (!request.forceDelete) {
      if (!request.sha) throw Error("No HEAD to compare.");
      // 工作树占用不能通过强制删除解决，须在合并检查之前报告。
      const worktree = await git.run([
        "for-each-ref",
        "--format=%(refname)%00%(worktreepath)",
        target.full,
      ]);
      if (
        worktree
          .split("\n")
          .some((line) => line.startsWith(target.full + "\0") && line.slice(target.full.length + 1))
      )
        throw Error("Branch is checked out in another worktree.");
      // Git 的 -d 优先检查上游。另检查 HEAD，避免丢失当前分支尚未包含的提交。
      const upstream = now.refs.find((ref) => ref.full === target.trackingRef);
      for (const base of new Set([request.sha, ...(upstream ? [upstream.sha] : [])])) {
        try {
          await git.run(["merge-base", "--is-ancestor", target.sha, base]);
        } catch (error) {
          if (error instanceof GitFailure && error.code === 1) throw new BranchNeedsForce();
          throw error;
        }
      }
    }
    return git.run(["branch", request.forceDelete ? "-D" : "-d", "--", target.name]);
  }
  if (action === "Switch" && target.kind === "Local")
    return git.run(["switch", "--no-guess", "--", target.name]);
  if (action === "Track" && target.kind === "Remotes") {
    await checkName(git, name);
    return git.run(["switch", "--track", "-c", name, "--", target.full]);
  }
  throw Error("Invalid branch action");
}

export async function checkName(git: Git, name: string) {
  if (!name || name.startsWith("-") || name === "HEAD" || name.includes("\uFFFD"))
    throw Error("Invalid branch name");
  await git.run(["check-ref-format", "refs/heads/" + name]);
}
