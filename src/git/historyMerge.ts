import { mkdir, rmdir, unlink, writeFile } from "fs/promises";
import { homedir } from "os";
import type { Conflict } from "./conflicts";
import { openDocument, type Document } from "./editor";
import { GitFailure, type Git } from "./executor";
import type { HistoryPatch } from "./historyPatch";
import {
  hasConflictMarkers,
  parseMergeText,
  replacementPatch,
  type MergeSource,
} from "./mergeBlocks";
import type { Change } from "./parse";
import { previewLimit } from "./previewLimit";

export type HistoryConflict = Conflict & { merge: MergeSource; original: Document };
export interface HistoryMerge {
  request: HistoryPatch;
  conflicts: HistoryConflict[];
  patches: string[];
  paths: string[];
}

// 系统 Git 2.39 的 merge-file 不支持 --object-id。只在应用私有目录处理副本，绝不向工作区写冲突标记。
async function mergeText(git: Git, texts: string[]) {
  const parent = homedir() + "/.config/gitui";
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const dir = parent + "/merge-" + Date.now() + "-" + Math.random().toString(36).slice(2);
  await mkdir(dir, { mode: 0o700 });
  const files: string[] = [];
  try {
    for (const text of texts) {
      const name = dir + "/" + files.length;
      files.push(name);
      await writeFile(name, text);
    }
    let output = "";
    try {
      const text = await git.run(
        [
          "merge-file",
          "--stdout",
          "--diff3",
          "-L",
          "Current",
          "-L",
          "Base",
          "-L",
          "Incoming",
          ...files,
        ],
        {
          limit: 2097152,
          inspect: (chunk) => {
            output += chunk;
          },
        },
      );
      return { text, conflicted: false };
    } catch (e) {
      // merge-file 的 1 至 127 表示冲突数，其余退出码是错误。
      if (
        !(e instanceof GitFailure) ||
        !e.code ||
        e.code < 1 ||
        e.code > 127 ||
        output.length > 2097152
      )
        throw e;
      return { text: output, conflicted: true };
    }
  } finally {
    await Promise.all(files.map((path) => unlink(path).catch(() => {})));
    await rmdir(dir);
  }
}

export async function mergeHistoricalFile(
  git: Git,
  request: HistoryPatch,
  file: Change,
  before: string,
  after: string,
) {
  if (file.status !== "M" || file.binary || file.oldPath)
    throw Error("Cannot merge this file automatically: " + file.path);
  const reverse = request.action === "Revert Selected Changes";
  const [base, incoming] = reverse ? [after, before] : [before, after];
  const original = await openDocument(git, file.path);
  const read = (oid: string) => git.run(["cat-file", "blob", oid], { limit: 2097152 });
  const ancestor = await read(base),
    theirs = await read(incoming);
  const inputs = [original.text, ancestor, theirs];
  if (
    inputs.some(
      (s) => s.includes("\0") || s.includes("\uFFFD") || previewLimit(s) || hasConflictMarkers(s),
    )
  )
    throw Error("Unsupported patch or file encoding.");
  const { text, conflicted } = await mergeText(git, inputs);
  if (!conflicted) return text === original.text ? "" : replacementPatch(original, text);
  const merge = parseMergeText(text, original.pathHeader);
  if (!merge || previewLimit(text) || text.includes("\uFFFD"))
    throw Error("Cannot parse merge result.");
  const conflict: HistoryConflict = {
    file,
    original,
    merge,
    incoming: reverse ? request.commit.parents[0] : request.commit.sha,
    operation: null,
    stages: base + ":" + incoming,
    working: original.text,
    ancestor,
    ours: { mode: original.mode, oid: request.state.head, text: original.text },
    theirs: { mode: original.mode, oid: incoming, text: theirs },
  };
  return conflict;
}

export function resolvedPatch(conflict: HistoryConflict, text: string) {
  if (hasConflictMarkers(text)) throw Error("Remove conflict markers first.");
  return text === conflict.original.text ? "" : replacementPatch(conflict.original, text);
}
