import { macTools, windows } from "../platform";
import { checkTree, checkState, commitState, scope, type CommitPlan } from "./commitScope";
import { run } from "process";
import { type Git } from "./executor";
import type { Change } from "./parse";
import { diff } from "./diff";
import { parsePatch, selectedPatch } from "./partial";

export type Part = {
  preview: string;
  context: number;
  ids: Set<number>;
  total: number;
};
const key = (f: Change) => f.source + ":" + f.path;

export async function commitParts(
  git: Git,
  all: Change[],
  plan: CommitPlan,
  write?: { args: string[]; message: string; expectedTree?: string; onCommit?: () => void },
) {
  const { files, parts, independent, state } = plan;
  const work = files.filter((f) => f.source !== "index");
  const staged = files.filter((f) => f.source === "index");
  const fullIndex = staged.filter((f) => !parts.has(key(f)));
  const included = new Set(files.map(key));
  for (const id of parts.keys())
    if (!included.has(id)) throw Error("Selection changed. Check files again.");
  // 工作区补丁以当前索引为基线。不要将它直接套到缺少基线的 HEAD。
  for (const f of work) {
    const base = all.find(
      (s) => s.source === "index" && (s.path === f.path || s.oldPath === f.path),
    );
    if (!independent && base && (!fullIndex.some((s) => s.path === base.path) || base.oldPath))
      throw Error("Include the complete staged version first: " + f.path);
  }
  if (windows) throw Error("Use Staging mode to commit on Windows");
  const tree = async () =>
    write ? (await git.run(["write-tree"])).trim() : git.previewIndexTree();
  const before = state.head,
    original = await tree();
  const root = (await git.run(["rev-parse", "--absolute-git-dir"])).slice(0, -1);
  if (!root.startsWith("/") || root.includes("\uFFFD")) throw Error("Unsupported Git directory");
  const indexFile =
    root + "/gitui-partial-" + Date.now() + "-" + Math.random().toString(36).slice(2);
  const temp = (command: string[], input?: string) =>
    git.run(command, { indexFile, input, timeout: 120000 });
  try {
    await temp(before ? ["read-tree", before] : ["read-tree", "--empty"]);
    // 完整暂存项从索引树复制，不能用磁盘内容覆盖同路径的未暂存修改。
    if (fullIndex.length)
      await temp([
        "reset",
        "-q",
        original,
        "--",
        ...fullIndex.flatMap((f) =>
          f.oldPath && f.status === "R" ? [f.oldPath, f.path] : [f.path],
        ),
      ]);
    const whole = work.filter((f) => !parts.has(key(f)));
    const names = (rows: Change[]) => [
      ...new Set(rows.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]))),
    ];
    if (whole.length) await temp(["add", "-A", "--", ...names(whole)]);
    for (const f of [...staged, ...work]) {
      const part = parts.get(key(f));
      if (!part) continue;
      if (f.status !== "M" || (await diff(git, f, null, part.context)).patch !== part.preview)
        throw Error("File changed. Select changes again: " + f.path);
      const input = selectedPatch(parsePatch(part.preview), part.ids, false);
      await temp(["apply", "--cached", "--whitespace=nowarn"], input);
    }
    if ((await tree()) !== original)
      throw Error("HEAD or index changed. Refresh and select again.");
    const touched = names(work);
    const externallyStaged = new Set(
      all.filter((f) => f.source === "index").flatMap((f) => names([f])),
    );
    const overlap = [...externallyStaged].filter((path) =>
      touched.some(
        (name) => name === path || name.startsWith(path + "/") || path.startsWith(name + "/"),
      ),
    );
    // 同路径已有外部暂存时，只在本次提交内容与真实索引一致时允许提交，避免丢失外部暂存。
    const proposed = (await temp(["write-tree"])).trim();
    if (independent && overlap.length) {
      if (await git.run(["diff", "--name-only", "-z", original, proposed, "--", ...overlap]))
        throw Error(
          "Selected changes overlap externally staged changes. Use Staging mode or unstage them first.",
        );
    }
    checkState(state, await commitState(git));
    checkTree(write?.expectedTree, proposed);
    if (!write) return scope(git, before, proposed, all, files, parts);
    write.onCommit?.();
    await temp(write.args, write.message);
    // 只有工作区来源需要推进真实索引。部分暂存项保留原索引，剩余差异自然留在 Staged。
    if (work.length) {
      try {
        if ((await tree()) !== original) throw Error("Index changed externally");
        await git.run(["reset", "-q", "HEAD", "--", ...touched]);
      } catch (error) {
        throw Error("Committed locally. Check the index before continuing: " + String(error));
      }
    }
  } finally {
    await run(macTools.remove, ["-f", "--", indexFile, indexFile + ".lock"], { timeoutMs: 10000 });
  }
}
