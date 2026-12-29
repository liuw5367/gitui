import type { Git } from "./executor";
import { commitState, checkState } from "./commitScope";
import { pending } from "./operation";
import { fullObjectId } from "./parse";
import { rangeDetails } from "./range";
import { t } from "../settings/i18n";

export type UndoTarget = { sha: string; branch: string };

async function inspect(git: Git, target: UndoTarget) {
  if (!fullObjectId(target.sha) || !target.branch.startsWith("refs/heads/"))
    throw Error(t("Select a local branch"));
  const state = await commitState(git);
  checkState({ head: target.sha, branch: target.branch, staged: "" }, state);
  if (await pending(git)) throw Error(t("Finish the current Git operation first"));
  const parents = (await git.run(["rev-list", "--parents", "-1", target.sha, "--"]))
    .trim()
    .split(" ");
  if (parents.length !== 2 || !fullObjectId(parents[1]))
    throw Error(t("Only ordinary commits can be undone"));
  const published = await git.run([
    "for-each-ref",
    "--contains=" + target.sha,
    "--count=1",
    "--format=%(refname)",
    "refs/remotes",
    "refs/tags",
  ]);
  if (published.trim()) throw Error(t("A remote branch or tag contains this commit"));
  return parents[1];
}

export async function previewUndo(git: Git, target: UndoTarget) {
  const parent = await inspect(git, target);
  const message = (
    await git.run(["log", "--no-show-signature", "-1", "--format=%B", target.sha, "--"])
  ).trimEnd();
  const { files } = await rangeDetails(git, {
    from: { sha: parent, label: "" },
    to: { sha: target.sha, label: "" },
  });
  return {
    parent,
    message,
    count: files.length,
    added: files.reduce((s, f) => s + (f.added ?? 0), 0),
    deleted: files.reduce((s, f) => s + (f.deleted ?? 0), 0),
  };
}

export async function undoCommit(git: Git, target: UndoTarget, parent: string) {
  if ((await inspect(git, target)) !== parent) throw Error(t("Commit changed"));
  checkState({ head: target.sha, branch: target.branch, staged: "" }, await commitState(git));
  // 带旧对象 ID 更新已确认的分支，拒绝并发移动。索引与工作树都不写入。
  await git.run(["update-ref", "-m", "undo last commit", target.branch, parent, target.sha]);
}
