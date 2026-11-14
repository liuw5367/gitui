import { changes } from "./changes";
import { pending, type Pending } from "./operation";
import type { Git } from "./executor";
import { paths } from "./write";

export type Resolution = "Continue" | "Abort" | "Mark resolved" | "Skip";

export async function recover(git: Git, state: Pending, action: Resolution, path?: string) {
  const now = await pending(git);
  if (!now || now.kind !== state.kind || now.target !== state.target || now.head !== state.head)
    throw Error("Operation changed. Refresh before continuing.");
  const conflicts = (await changes(git)).filter((f) => f.source === "conflict");
  if (action === "Mark resolved") {
    const file = conflicts.find((f) => f.path === path);
    if (!file) throw Error("Conflict changed. Refresh and retry.");
    const names = paths([file]);
    await git.run(["diff", "--check", "--", ...names]);
    await git.run(["add", "--", ...names]);
    return;
  }
  if (action === "Continue" && conflicts.length) throw Error("Resolve all conflicts first.");
  if (action === "Skip" && (now.kind === "Merge" || now.kind === "Revert"))
    throw Error("Cannot skip this operation");
  await git.run([now.kind.toLowerCase(), "--" + action.toLowerCase()], { timeout: 120000 });
  await checkRestore(git);
}

// Git 的自动 stash 恢复冲突时主操作仍可能返回 0，需要再检查工作树。
export async function checkRestore(git: Git) {
  if ((await changes(git)).some((f) => f.source === "conflict"))
    throw Error("Integration finished with conflicts. Review files and stash before continuing.");
}
