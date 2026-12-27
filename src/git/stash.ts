import { changes } from "./changes";
import type { Git } from "./executor";
import { pending } from "./operation";

export interface Stash {
  oid: string;
  title: string;
  index?: number;
  parent?: string;
  time?: number;
}
export const stashRowKey = (stash: Stash) => "stash:" + stash.index + ":" + stash.oid;
export const listArgs = ["stash", "list", "-1", "--format=%H%x00%gs"];
export async function latestStash(git: Git): Promise<Stash | null> {
  const [oid, title] = (await git.run(listArgs)).trimEnd().split("\0");
  return oid && title ? { oid, title } : null;
}

async function tracked(git: Git) {
  if (await pending(git)) throw Error("Finish or abort the current operation first.");
  const files = await changes(git);
  if (files.some((f) => f.source === "conflict")) throw Error("Resolve conflicts first.");
  return files.some((f) => f.source !== "untracked");
}

// 自动储藏消息附带本地可读时间供恢复核对；手动储藏只保留名称，Git 会显示为 “On branch: Manual · name”。
export function formatStashTime(at = Date.now()) {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    "-" +
    two(d.getMonth() + 1) +
    "-" +
    two(d.getDate()) +
    " " +
    two(d.getHours()) +
    ":" +
    two(d.getMinutes()) +
    ":" +
    two(d.getSeconds())
  );
}
export function stashMessage(action: string, at = Date.now()) {
  return action.startsWith("Auto · ") ? action + " · " + formatStashTime(at) : action;
}

export async function saveStash(git: Git, action: string, include = false) {
  if (!(await tracked(git)) && !(include && (await changes(git)).length))
    throw Error("No tracked changes to stash.");
  const message = stashMessage(action);
  await git.run(["stash", "push", ...(include ? ["--include-untracked"] : []), "-m", message], {
    timeout: 120000,
  });
  const saved = await latestStash(git);
  if (!saved?.title.endsWith(message) || (await tracked(git)))
    throw Error("Cannot verify saved edits. Inspect the stash list before continuing.");
  return saved;
}

export async function popStash(git: Git, saved: Stash) {
  if (await tracked(git)) throw Error("Commit or stash tracked edits before restoring.");
  if ((await latestStash(git))?.oid !== saved.oid) throw Error("Stash changed. Refresh and retry.");
  // 按对象还原，避免误用外部应用刚压入的新条目。还原失败时保留原储藏。
  await git.run(["stash", "apply", "--index", saved.oid], { timeout: 120000 });
  if ((await latestStash(git))?.oid !== saved.oid)
    throw Error("Edits restored. Stash list changed, so the entry was kept.");
  await git.run(["stash", "drop", "stash@{0}"]);
}

// Git 原生 --autostash 默认不按原索引恢复。已有暂存项时单独保存并按对象恢复。
export async function hasStaged(git: Git) {
  return (await changes(git)).some((f) => f.source === "index");
}

// 只有主操作已成功时才单独报告恢复失败，避免用户重复执行已完成的切换或合并。
export class StashRestoreError extends Error {}

export async function withStash<T>(git: Git, action: string, run: () => Promise<T>): Promise<T> {
  if (!(await tracked(git))) return run();
  const head = (await git.run(["rev-parse", "HEAD"])).trim();
  const saved = await saveStash(git, "Auto · " + action + " · " + head.slice(0, 8));
  let failure = "";
  let result!: T;
  try {
    result = await run();
  } catch (error) {
    failure = String(error);
  }
  try {
    await popStash(git, saved);
  } catch (error) {
    const Failure = failure ? Error : StashRestoreError;
    throw new Failure(
      [
        failure || action + " completed.",
        "Check stash " + saved.oid.slice(0, 8) + " before retrying.",
        String(error),
      ].join(" "),
    );
  }
  if (failure) throw Error(failure);
  return result;
}
