import { changes } from "./changes";
import { checkState, commitState, type CommitState } from "./commitScope";
import type { Git } from "./executor";
import { pending } from "./operation";
import type { Change } from "./parse";
import { latestStash } from "./stash";

export interface StashSelection {
  files: Change[];
  state: CommitState;
  whole: string[];
}
export function selectionIssue(files: Change[], state: CommitState) {
  if (!state.head) return "Create the first commit before stashing.";
  const paths = new Set(files.map((f) => f.path));
  if (!files.length) return "No changes to stash";
  if (
    files.some(
      (f) =>
        !f.path ||
        f.path.endsWith("/") ||
        f.oldPath ||
        f.netRecreated ||
        f.submodule ||
        !["work", "untracked", "index"].includes(f.source),
    )
  )
    return "Select ordinary files without renames or submodules.";
  // commitState 的 --raw --no-renames -z 输出交替存放元数据和路径。
  // Git 即使指定路径也会保存整个索引，不能让范围外的暂存文件进入储藏。
  const raw = state.staged.split("\0");
  for (let i = 1; i < raw.length; i += 2) {
    if (!paths.has(raw[i])) return "Unstage changes outside the selection before stashing.";
    const [oldMode, newMode] = raw[i - 1].slice(1).split(" ");
    if (oldMode === "160000" || newMode === "160000") return "Submodules are not supported.";
  }
  return "";
}

export async function saveSelectedStash(
  git: Git,
  selection: StashSelection,
  message: string,
  include: boolean,
  whole: boolean,
) {
  const files = selection.files.filter((f) => include || f.source !== "untracked");
  const issue = selectionIssue(files, selection.state);
  if (issue) throw Error(issue);
  if (selection.whole.length && !whole) throw Error("Confirm whole files before stashing.");
  if (await pending(git)) throw Error("Finish or abort the current operation first.");
  const before = await latestStash(git);
  const actual = await changes(git);
  if (actual.some((f) => f.source === "conflict")) throw Error("Resolve conflicts first.");
  const paths = new Set(files.map((f) => f.path));
  const untracked = new Set(files.filter((f) => f.source === "untracked").map((f) => f.path));
  const matched = new Set<string>();
  for (const f of actual) {
    // 同名路径可能从文件变成目录。即便禁用通配符，Git 仍会递归匹配子路径。
    for (let i = f.path.indexOf("/"); i >= 0; i = f.path.indexOf("/", i + 1)) {
      if (paths.has(f.path.slice(0, i))) throw Error("Selection includes unexpected paths.");
    }
    if (!paths.has(f.path)) continue;
    if (f.oldPath || untracked.has(f.path) !== (f.source === "untracked"))
      throw Error("File changed. Select changes again.");
    matched.add(f.path);
  }
  if (matched.size !== paths.size) throw Error("File changed. Select changes again.");
  const index = await git.run(["ls-files", "--stage", "-z", "--", ...paths]);
  for (const record of index.split("\0")) {
    if (!record) continue;
    if (record.startsWith("160000 ")) throw Error("Submodules are not supported.");
    if (!paths.has(record.slice(record.indexOf("\t") + 1)))
      throw Error("Selection includes unexpected paths.");
  }
  checkState(selection.state, await commitState(git));
  // executor 保持 --literal-pathspecs，文件名中的通配符不能扩大储藏范围。
  await git.run(
    [
      "stash",
      "push",
      ...(untracked.size ? ["--include-untracked"] : []),
      "-m",
      message,
      "--",
      ...paths,
    ],
    { timeout: 120000 },
  );
  const saved = await latestStash(git);
  if (!saved || saved.oid === before?.oid || (await changes(git)).some((f) => paths.has(f.path)))
    throw Error("Cannot verify saved edits. Inspect the stash list before continuing.");
}
