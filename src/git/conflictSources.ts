import type { Git } from "./executor";
import type { Ref } from "./refs";
import type { Pending } from "./operation";

export type SourceRef = { sha: string; branch?: string; subject?: string };
export type ConflictSources = { head: SourceRef; target: SourceRef; base?: SourceRef };

// 仅在同一 SHA 有明确引用时显示分支名，优先当前分支、本地分支，再考虑远端和标签。
export function sourceBranch(sha: string, refs: Ref[]): string | undefined {
  const matches = refs.filter((ref) => ref.sha === sha);
  if (!matches.length) return;
  return (
    matches.find((ref) => ref.kind === "Local" && ref.current) ??
    matches.find((ref) => ref.kind === "Local") ??
    matches.find((ref) => ref.kind === "Remotes") ??
    matches.find((ref) => ref.kind === "Tags")
  )?.name;
}

export async function loadConflictSources(
  git: Git,
  operation: Pending,
  refs: Ref[],
): Promise<ConflictSources> {
  const subject = (sha: string) =>
    git
      .run(["log", "-1", "--format=%s", sha])
      .then((text) => text.trim() || undefined)
      .catch(() => undefined);
  const baseSha = await git
    .run(["merge-base", operation.head, operation.target])
    .then((text) => text.trim() || undefined)
    .catch(() => undefined);
  const [headSubject, targetSubject, baseSubject] = await Promise.all([
    subject(operation.head),
    subject(operation.target),
    baseSha ? subject(baseSha) : Promise.resolve(undefined),
  ]);
  return {
    head: {
      sha: operation.head,
      branch: sourceBranch(operation.head, refs),
      subject: headSubject,
    },
    target: {
      sha: operation.target,
      branch: sourceBranch(operation.target, refs),
      subject: targetSubject,
    },
    base: baseSha
      ? { sha: baseSha, branch: sourceBranch(baseSha, refs), subject: baseSubject }
      : undefined,
  };
}
