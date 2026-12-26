import { checkState, commitState, type CommitState } from "./commitScope";
import { comparison } from "./details";
import type { Git } from "./executor";
import { pending } from "./operation";
import type { Change, Commit } from "./parse";

export interface HistoryPatch {
  commit: Commit;
  files: Change[];
  state: CommitState;
  action: "Revert Selected Changes" | "Cherry-Pick Selected Changes";
}

export async function applyHistoryPatch(git: Git, request: HistoryPatch) {
  const { files, commit, state, action } = request;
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
  const raw = (await git.run([...base, "--raw", "-z", "--", ...paths])).split("\0");
  const selected = new Set(paths);
  for (let i = 0; i < raw.length - 1; i += 2) {
    const [before, after] = raw[i].slice(1).split(" ");
    if (before === "160000" || after === "160000") throw Error("Submodules are not supported.");
    if (!selected.delete(raw[i + 1])) throw Error("Selection includes unexpected paths.");
  }
  if (selected.size) throw Error("Selection no longer matches the commit.");
  const input = await git.run([
    ...base,
    "-p",
    "--binary",
    "--full-index",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--",
    ...paths,
  ]);
  // 进程输出经文本解码，遇到替代字符时不冒险写入损坏的内容。
  if (!input || input.includes("\uFFFD")) throw Error("Unsupported patch or file encoding.");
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
  const args = ["apply", "--whitespace=nowarn"];
  if (action === "Revert Selected Changes") args.push("--reverse");
  await git.run([...args, "--check"], { input });
  await git.run(args, { input });
  return paths;
}
