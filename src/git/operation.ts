import { GitFailure, type Git } from "./executor";

export interface Pending {
  kind: "Merge" | "Rebase" | "Cherry-pick" | "Revert";
  target: string;
  head: string;
}

export async function pending(git: Git): Promise<Pending | null> {
  for (const kind of ["Merge", "Rebase", "Cherry-pick", "Revert"] as const) {
    try {
      const target = (
        await git.run([
          "rev-parse",
          "--verify",
          "--quiet",
          kind === "Cherry-pick" ? "CHERRY_PICK_HEAD" : kind.toUpperCase() + "_HEAD",
        ])
      ).trim();
      // 某些 Git 版本在 --continue 完成后仍保留 REBASE_HEAD。让变基后端确认是否仍有当前补丁。
      if (kind === "Rebase") {
        try {
          await git.run(["rebase", "--show-current-patch"], { chunk: () => {} });
        } catch (error) {
          if (error instanceof GitFailure && error.code === 128) continue;
          throw error;
        }
      }
      const head = (await git.run(["rev-parse", "HEAD"])).trim();
      return { kind, target, head };
    } catch (e) {
      if (!(e instanceof GitFailure) || e.code !== 1) throw e;
    }
  }
  return null;
}
