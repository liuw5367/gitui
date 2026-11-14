import { changes } from "./changes";
import { details } from "./details";
import type { Git } from "./executor";
import { pending } from "./operation";
import { commits, format, type Commit } from "./parse";
import type { Stash } from "./stash";

export const historyFormat = "--format=%H%x00%gs%x00%P%x00%ct";
export async function stashHistory(git: Git) {
  const raw = await git.run(["stash", "list", "-z", historyFormat]);
  const parts = raw.split("\0");
  const rows: Stash[] = [];
  for (let i = 0; i + 3 < parts.length; i += 4)
    rows.push({
      oid: parts[i],
      title: parts[i + 1],
      index: rows.length,
      parent: parts[i + 2].split(" ")[0],
      time: Number(parts[i + 3]),
    });
  return rows;
}

export async function stashFiles(git: Git, saved: Stash) {
  async function revision(oid: string): Promise<Commit> {
    const row = commits(
      await git.run(["log", "-1", "-z", "--no-show-signature", "--format=" + format, oid, "--"]),
    )[0];
    if (!row || row.sha !== oid) throw Error("Stash no longer available.");
    return row;
  }
  const tip = await revision(saved.oid);
  // 储藏的第二父提交保存 Index，第三父提交（如有）是未跟踪文件的独立根树。
  const groups = [];
  for (const [title, commit] of [
    ["Staged", await revision(tip.parents[1])],
    ["Unstaged", { ...tip, parents: [tip.parents[1]] }],
    ["Untracked", tip.parents[2] ? await revision(tip.parents[2]) : null],
  ] as [string, Commit | null][]) {
    if (!commit) continue;
    const { files } = await details(git, commit);
    if (files.length) groups.push({ title, files: files.map((f) => ({ ...f, revision: commit })) });
  }
  return { tip, groups };
}

export async function changeStash(git: Git, saved: Stash, action: "Apply" | "Pop" | "Drop") {
  if (await pending(git)) throw Error("Finish or abort the current operation first.");
  const index = saved.index;
  if (index === undefined || (await stashHistory(git))[index]?.oid !== saved.oid)
    throw Error("Stash changed. Refresh and retry.");
  const files = await changes(git);
  if (files.some((f) => f.source === "conflict")) throw Error("Resolve conflicts first.");
  if (action !== "Drop") {
    if (files.some((f) => f.source !== "untracked"))
      throw Error("Commit or stash tracked edits before restoring.");
    await git.run(["stash", "apply", "--index", saved.oid], { timeout: 120000 });
    if (action === "Apply") return;
  }
  if ((await stashHistory(git))[index]?.oid !== saved.oid)
    throw Error("Stash list changed. The entry was kept.");
  await git.run(["stash", "drop", "stash@{" + index + "}"]);
}
