import type { Git } from "./executor";
import { openDocument, saveDocument } from "./editor";
import { replacementPatch } from "./mergeBlocks";
import { pending } from "./operation";
import type { Commit } from "./parse";
import { previewLimit, readPreview } from "./previewLimit";
import { treeEntries } from "./snapshot";

async function indexEntry(git: Git, path: string) {
  const entry = await git.run(["ls-files", "--stage", "-z", "--", path]);
  if (
    !entry.startsWith("100") ||
    !entry.endsWith(" 0\t" + path + "\0") ||
    entry.split("\0").length !== 2
  )
    throw Error("Restore requires a tracked regular file without conflicts.");
  return entry;
}

export async function planRestore(git: Git, commit: Commit, path: string) {
  const index = await indexEntry(git, path);
  const disk = await openDocument(git, path);
  const [file] = treeEntries(await git.run(["ls-tree", "-z", commit.sha, "--", path]), commit);
  if (file?.path !== path || !file.mode?.startsWith("100") || !file.object)
    throw Error("Not a regular file in this commit.");
  const { text, message } = await readPreview(git, ["cat-file", "blob", file.object]);
  if (text === undefined) throw Error(message);
  const patch = text === disk.text ? "" : replacementPatch(disk, text);
  if (patch.length > 2097152 || previewLimit(patch)) throw Error("Restore preview too large.");
  return { index, disk, text, patch };
}

export async function restoreVersion(git: Git, plan: Awaited<ReturnType<typeof planRestore>>) {
  if ((await pending(git)) || (await indexEntry(git, plan.disk.path)) !== plan.index)
    throw Error("Repository changed. Preview again.");
  await saveDocument(git, plan.disk, plan.text);
}
