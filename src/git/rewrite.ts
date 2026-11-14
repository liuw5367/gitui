import { hasStaged, withStash } from "./stash";
import { checkRestore } from "./recovery";
import { verify, type Base } from "./branches";
import { changes } from "./changes";
import type { Git } from "./executor";
import { commits, format, type Commit } from "./parse";

export type Mode = "Edit message" | "Squash" | "Interactive rebase";
export type Step = "pick" | "fixup" | "squash" | "drop" | "reword";
export interface Row {
  commit: Commit;
  step: Step;
}
export interface Rewrite extends Base {
  mode: Mode;
  selected: Commit[];
}
export interface Plan {
  rows: Row[];
  message: string;
  upstream: string;
}

async function ready(git: Git, req: Base, allowDirty = false) {
  const now = await verify(git, req);
  if (!req.ref || !req.sha) throw Error("Switch to a local branch first.");
  if (!allowDirty && (await changes(git)).some((f) => f.source !== "untracked"))
    throw Error("Commit or stash tracked changes first.");
  return now;
}

export async function prepare(git: Git, req: Rewrite): Promise<Plan> {
  await ready(git, req, true);
  const first = req.selected[0];
  if (req.mode === "Squash" && req.selected.length < 2) throw Error("Select at least two commits.");
  if (!first) throw Error("Select a commit first.");
  const tail = commits(
    await git.run([
      "log",
      "--first-parent",
      "--reverse",
      "-z",
      "--no-show-signature",
      "--format=" + format,
      first.sha + ".." + req.sha,
      "--",
    ]),
  );
  const chain = [first, ...tail];
  if (
    chain.at(-1)?.sha !== req.sha ||
    chain.some((c, i) => i > 0 && c.parents[0] !== chain[i - 1].sha)
  )
    throw Error("Select commits on the current branch’s first-parent history.");
  if (chain.some((c) => c.parents.length > 1))
    throw Error("This range contains merges. Select a linear range after the last merge.");
  if (req.selected.some((c, i) => chain[i]?.sha !== c.sha))
    throw Error("Select consecutive commits without gaps.");
  const rows = chain.map((commit, i): Row => ({
    commit,
    step:
      req.mode === "Interactive rebase"
        ? "pick"
        : i === 0
          ? "reword"
          : i < req.selected.length
            ? "fixup"
            : "pick",
  }));
  let message = "";
  if (req.mode !== "Interactive rebase") {
    const raw = await git.run([
      "log",
      "-z",
      "--no-walk=unsorted",
      "--no-show-signature",
      "--format=%B",
      ...req.selected.map((c) => c.sha),
      "--",
    ]);
    message = raw
      .split("\0")
      .map((t) => t.trimEnd())
      .filter(Boolean)
      .join("\n\n");
    if (message.includes("\uFFFD")) throw Error("Cannot safely decode the commit message.");
  }
  return { rows, message, upstream: first.parents[0] ?? "" };
}

export function todo(rows: Row[], original: Row[]) {
  const ids = new Set(original.map((r) => r.commit.sha));
  if (rows.length !== original.length) throw Error("Commit range changed");
  let kept = false;
  const lines = [];
  for (const { commit, step } of rows) {
    if (!ids.delete(commit.sha) || !["pick", "fixup", "squash", "drop", "reword"].includes(step))
      throw Error("Invalid rebase plan");
    if (!kept && (step === "fixup" || step === "squash"))
      throw Error("Keep a commit before combining changes.");
    if (step !== "drop") kept = true;
    lines.push(step + " " + commit.sha);
  }
  if (!kept) throw Error("Keep at least one commit.");
  return lines.join("\n") + "\n";
}

// 由 Git 生成对象 ID，编辑器仅接受完整的十六进制 ID。消息和 todo 经标准输入写入，绝不拼进 shell。
async function blob(git: Git, text: string) {
  return (await git.run(["hash-object", "-w", "--stdin"], { input: text })).trim();
}

export async function applyPlan(
  git: Git,
  req: Rewrite,
  rows: Row[],
  message: string,
  autoStash = false,
): Promise<RestorePoint | null> {
  const original = await prepare(git, req);
  const sequence = todo(rows, original.rows);
  if (req.mode !== "Interactive rebase" && (!message.trim() || message.includes("\0")))
    throw Error("Enter a commit message.");
  if (autoStash && (await hasStaged(git)))
    return withStash(git, req.mode, () => applyPlan(git, req, rows, message));
  const editor =
    req.mode === "Interactive rebase" ? undefined : await blob(git, message.trimEnd() + "\n");
  const plan = await blob(git, sequence);
  await ready(git, req, autoStash);
  await git.run(
    [
      "rebase",
      "-i",
      "--no-update-refs",
      "--no-autosquash",
      "--no-rebase-merges",
      autoStash ? "--autostash" : "--no-autostash",
      "--keep-empty",
      "--empty=keep",
      "--reapply-cherry-picks",
      original.upstream || "--root",
    ],
    { rewrite: { plan, editor }, timeout: 180000 },
  );
  await checkRestore(git);
  const sha = (await git.run(["rev-parse", "HEAD"])).trim();
  const branch = (await git.run(["symbolic-ref", "-q", "HEAD"])).trim();
  if (branch === req.ref?.full && sha !== req.sha)
    return { head: req.head, ref: req.ref, sha, original: req.sha };
  return null;
}

export interface RestorePoint extends Base {
  original: string;
}

// 仅撤回本次操作的提交范围。遇到之后的新提交、切换分支或已跟踪改动时不能覆盖。
export async function restore(git: Git, point: RestorePoint) {
  await ready(git, point);
  await git.run(["reset", "--keep", point.original]);
}
