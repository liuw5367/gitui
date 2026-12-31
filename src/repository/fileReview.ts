import type { Git } from "../git/executor";
import type { Change } from "../git/parse";

// 同路径的暂存、工作区及不同变更列表副本共享审查标记，任何一侧变化都需重审。
// 只保留补丁头中的完整对象 ID 和模式，不长期保存文件内容。
export async function reviewStamp(git: Git, file: Change) {
  const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
  const flags = [
    "--full-index",
    "--no-color",
    "--no-textconv",
    "--no-ext-diff",
    "--unified=0",
    "--",
  ];
  const pending = file.source === "untracked";
  const patch = await git.run(
    pending
      ? ["diff", "--no-index", ...flags, "/dev/null", file.path]
      : ["diff", "--no-renames", ...flags, ...paths],
  );
  const headers = patch
    .split("\n")
    .filter(
      (line) =>
        line.startsWith("index ") ||
        line.startsWith("old mode ") ||
        line.startsWith("new mode ") ||
        line.startsWith("deleted file mode ") ||
        line.startsWith("new file mode "),
    );
  const index = await git.run(["ls-files", "--stage", "-z", "--", ...paths]);
  return JSON.stringify([file.status, file.oldPath, index, headers]);
}

export function reviewQueue(files: Change[], done: Map<string, string>, current?: string) {
  const at = files.findIndex((f) => f.path === current);
  return [...files.slice(at + 1), ...files.slice(0, at + 1)].find(
    (f) => f.path !== current && !done.has(f.path),
  );
}
