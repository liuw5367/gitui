import { mergeHistoricalFile, type HistoryMerge } from "./historyMerge";
import { GitFailure, type Git } from "./executor";
import { checkState, commitState, type CommitState } from "./commitScope";
import { comparison } from "./details";

import { pending } from "./operation";
import type { Change, Commit } from "./parse";

export interface HistoryPatch {
  commit: Commit;
  files: Change[];
  state: CommitState;
  action: "Revert Selected Changes" | "Cherry-Pick Selected Changes";
}

export async function applyHistoryPatch(git: Git, request: HistoryPatch) {
  const { files, commit, action } = request;
  if (
    !files.length ||
    files.some((f) => f.source !== "commit" || f.submodule || f.range || f.object)
  )
    throw Error("Select files from a single commit.");
  const paths = [...new Set(files.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path])))];
  // 与详情页使用同一父提交。重命名拆为增删，避免限制路径后 Git 重新配对。
  const base = [
    ...comparison(commit),
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--no-renames",
  ];
  // --no-renames 下每对记录为模式等元数据及一个完整路径。避免路径指向目录时扩大范围。
  const blobs = new Map<string, [string, string]>();
  const raw = (await git.run([...base, "--raw", "--no-abbrev", "-z", "--", ...paths])).split("\0");
  const selected = new Set(paths);
  for (let i = 0; i < raw.length - 1; i += 2) {
    const [before, after, oldId, newId] = raw[i].slice(1).split(" ");
    if (before === after && before.startsWith("100")) blobs.set(raw[i + 1], [oldId, newId]);
    if (before === "160000" || after === "160000") throw Error("Submodules are not supported.");
    if (!selected.delete(raw[i + 1])) throw Error("Selection includes unexpected paths.");
  }
  if (selected.size) throw Error("Selection no longer matches the commit.");
  const patch = (names: string[]) =>
    git.run([
      ...base,
      ...(action === "Revert Selected Changes" ? ["-R"] : []),
      "-p",
      "--binary",
      "--full-index",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "--",
      ...names,
    ]);
  const input = await patch(paths);
  // 进程输出经文本解码，遇到替代字符时不冒险写入损坏的内容。
  if (!input || input.includes("\uFFFD")) throw Error("Unsupported patch or file encoding.");
  await checkTarget(git, request, paths);
  try {
    await git.run([...apply, "--check"], { input });
  } catch (e) {
    if (!(e instanceof GitFailure) || e.code !== 1) throw e;
    // 将能直接应用的补丁保留在内存中。其余普通文本文件逐个三方合并，最后整批检查和写入。
    const plan: HistoryMerge = { request, paths, patches: [], conflicts: [] };
    let size = input.length;
    for (const file of files) {
      const part =
        files.length === 1
          ? input
          : await patch(file.oldPath ? [file.oldPath, file.path] : [file.path]);
      if (!part || part.includes("\uFFFD")) throw Error("Unsupported patch or file encoding.");
      try {
        await git.run([...apply, "--check"], { input: part });
        plan.patches.push(part);
      } catch (error) {
        const pair = blobs.get(file.path);
        if (!(error instanceof GitFailure) || error.code !== 1 || !pair) throw error;
        const merged = await mergeHistoricalFile(git, request, file, pair[0], pair[1]);
        if (typeof merged === "string") {
          size += merged.length;
          plan.patches.push(merged);
        } else {
          size +=
            merged.merge.text.length +
            merged.original.text.length +
            (merged.ancestor?.length ?? 0) +
            (merged.theirs?.text?.length ?? 0);
          plan.conflicts.push(merged);
        }
        if (size > 16777216) throw Error("Output exceeds preview limit");
      }
    }
    if (plan.conflicts.length) return plan;
    return finishHistoryMerge(git, plan);
  }
  await git.run(apply, { input });
  return paths;
}

const apply = ["apply", "--whitespace=nowarn"];

async function checkTarget(git: Git, request: HistoryPatch, paths: string[]) {
  const state = request.state;
  if (await pending(git)) throw Error("Finish the current Git operation first.");
  checkState(state, await commitState(git));
  const dirty = await git.run([
    "status",
    "--porcelain=v1",
    "-z",
    "--ignored",
    "--untracked-files=all",
    "--",
    ...paths,
  ]);
  if (dirty) throw Error("Selected paths have local changes. Commit or stash them first.");
}

export async function finishHistoryMerge(git: Git, plan: HistoryMerge) {
  await checkTarget(git, plan.request, plan.paths);
  const input = plan.patches.join("");
  if (input) {
    await git.run([...apply, "--check"], { input });
    await git.run(apply, { input });
  }
  return plan.paths;
}
