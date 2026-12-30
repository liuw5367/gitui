import type { Change } from "./parse";
import { diff } from "./diff";
import { changes, diffFlags } from "./changes";
import { pending } from "./operation";
import type { Git } from "./executor";

export interface PatchLine {
  id: number;
  raw: string;
  before?: number;
  after?: number;
}
export interface Block {
  header: string;
  old: number;
  next: number;
  lines: PatchLine[];
}
export interface PartialPatch {
  header: string;
  blocks: Block[];
}
export type PartialAction = "Stage lines" | "Unstage lines" | "Discard lines";

// 仅解析预览中的单文件普通文本补丁。保留 CR 和未终止行标记，拒绝含模式变更等额外元数据的输入。
export function parsePatch(patch: string): PartialPatch {
  const lines = patch.split("\n");
  if (lines.pop() !== "") throw Error("Incomplete patch");
  let i = 0;
  while (i < lines.length && !lines[i].startsWith("@@ ")) i++;
  const prefix = lines.slice(0, i);
  if (
    prefix.length !== 4 ||
    !prefix[0].startsWith("diff --git ") ||
    !prefix[1].startsWith("index ") ||
    !prefix[2].startsWith("--- ") ||
    !prefix[3].startsWith("+++ ")
  )
    throw Error("Use whole-file actions for this patch.");
  const blocks: Block[] = [];
  while (i < lines.length) {
    const header = lines[i++];
    // @@ -旧行号,旧行数 +新行号,新行数 @@ 的行数为 1 时 Git 会省略逗号和行数。
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(header);
    if (!match) throw Error("Unsupported patch header");
    const old = Number(match[1]),
      next = Number(match[3]);
    const block: Block = { header, old, next, lines: [] };
    let left = old,
      right = next;
    while (i < lines.length && !lines[i].startsWith("@@ ")) {
      const raw = lines[i++];
      if (raw.startsWith("\\ ")) {
        if (!block.lines.length) throw Error("Unexpected newline marker");
        block.lines[block.lines.length - 1].raw += "\n" + raw;
        continue;
      }
      if (![" ", "+", "-"].includes(raw[0])) throw Error("Unsupported change");
      block.lines.push({
        id: i,
        raw,
        before: raw[0] === "+" ? undefined : left++,
        after: raw[0] === "-" ? undefined : right++,
      });
    }
    if (left - old !== Number(match[2] ?? 1) || right - next !== Number(match[4] ?? 1))
      throw Error("Incomplete change");
    blocks.push(block);
  }
  return { header: prefix.join("\n") + "\n", blocks };
}

export const changed = (line: PatchLine) => line.raw[0] !== " ";

// 丢弃替换行时恢复对应旧行。等长替换按行序配对，长度不同时须选中整个替换的一侧。
export function discardPatch(patch: PartialPatch, selection: Set<number>) {
  const ids = new Set(selection);
  const blocks = patch.blocks.map((block) => {
    const lines: PatchLine[] = [];
    for (let i = 0; i < block.lines.length;) {
      if (!changed(block.lines[i])) {
        lines.push(block.lines[i++]);
        continue;
      }
      const edits: PatchLine[] = [];
      while (i < block.lines.length && changed(block.lines[i])) edits.push(block.lines[i++]);
      const old = edits.filter((line) => line.raw[0] === "-");
      const next = edits.filter((line) => line.raw[0] === "+");
      if (!old.length || !next.length || !edits.some((line) => ids.has(line.id))) {
        lines.push(...edits);
      } else if (old.length === next.length) {
        // 按配对顺序排列补丁，未选中的新行保留在原位置。
        for (let j = 0; j < old.length; j++) {
          if (ids.has(old[j].id) || ids.has(next[j].id)) {
            ids.add(old[j].id);
            ids.add(next[j].id);
          }
          lines.push(old[j], next[j]);
        }
      } else if (old.every((line) => ids.has(line.id)) || next.every((line) => ids.has(line.id))) {
        for (const line of edits) ids.add(line.id);
        lines.push(...edits);
      } else {
        throw Error("Select the whole replacement to discard it safely.");
      }
    }
    return { ...block, lines };
  });
  return selectedPatch({ ...patch, blocks }, ids, true);
}

export function selectedPatch(patch: PartialPatch, ids: Set<number>, reverse: boolean) {
  let result = patch.header,
    offset = 0;
  for (const block of patch.blocks) {
    const edits = block.lines.filter(changed);
    const selected = edits.filter((line) => ids.has(line.id));
    if (!selected.length) continue;
    if (selected.length !== edits.length && block.lines.some((line) => line.raw.includes("\n")))
      throw Error("Select the whole block when the final newline changes.");
    const output: string[] = [];
    for (const line of block.lines) {
      if (!changed(line) || ids.has(line.id)) output.push(line.raw);
      // 正向暂存以旧侧为准，反向撤销以新侧为准。未选源行保留为上下文。
      else if (line.raw[0] === (reverse ? "+" : "-")) output.push(" " + line.raw.slice(1));
    }
    const minus = output.filter((l) => l[0] !== "+").length;
    const plus = output.filter((l) => l[0] !== "-").length;
    // 空区间使用前一行的行号，例如空文件开头是 0,0。
    const shift = offset + Number(minus === 0) - Number(plus === 0);
    const old = reverse ? block.next - shift : block.old;
    const next = reverse ? block.next : block.old + shift;
    result +=
      "@@ -" + old + "," + minus + " +" + next + "," + plus + " @@\n" + output.join("\n") + "\n";
    offset += plus - minus;
  }
  if (result === patch.header) throw Error("Select at least one change");
  return result;
}

export class StalePartialPreview extends Error {
  constructor() {
    super("File changed. Refresh before applying a partial patch.");
  }
}

export async function partial(
  git: Git,
  file: Change,
  preview: string,
  context: number,
  ids: Set<number>,
  action: PartialAction,
) {
  if (file.status !== "M" || file.source !== (action === "Unstage lines" ? "index" : "work"))
    throw Error("Select a modified tracked file");
  if (file.baseline && action !== "Discard lines")
    throw Error("Use Staging mode to change the index.");
  const current = await diff(git, file, null, context, false);
  if (current.patch !== preview) throw new StalePartialPreview();
  const parsed = parsePatch(preview);
  const input =
    action === "Discard lines"
      ? discardPatch(parsed, ids)
      : selectedPatch(parsed, ids, action !== "Stage lines");
  const args = [
    "apply",
    "--whitespace=nowarn",
    ...(action !== "Discard lines" ? ["--cached"] : []),
    ...(action === "Stage lines" ? [] : ["--reverse"]),
  ];
  await git.run([...args, "--check"], { input });
  // Changelists 展示 HEAD 到工作树的净差异。先撤销该文件的暂存，保留未选中的工作树内容。
  let staged = "";
  if (file.baseline && action === "Discard lines") {
    const rows = await changes(git);
    if (rows.some((f) => f.source === "conflict")) throw Error("Resolve conflicts first");
    const overlap = rows.filter(
      (f) => f.source === "index" && (f.path === file.path || f.oldPath === file.path),
    );
    if (overlap.length) {
      if (overlap.length !== 1 || overlap[0].status !== "M" || overlap[0].path !== file.path)
        throw Error("Use whole-file actions for staged renames or type changes.");
      if (await pending(git)) throw Error("Finish the current Git operation first.");
      const head = (await git.run(["rev-parse", "--verify", "HEAD"])).trim();
      const base = (await git.run(["rev-parse", "--verify", file.baseline])).trim();
      if (head !== base) throw new StalePartialPreview();
      staged = await git.run([
        "diff",
        "--cached",
        ...diffFlags,
        "--binary",
        "--full-index",
        "--",
        file.path,
      ]);
      if (!staged || staged.includes("\uFFFD")) throw Error("Cannot safely decode staged changes");
      await git.run(["apply", "--cached", "--reverse", "--check", "--whitespace=nowarn"], {
        input: staged,
      });
    }
  }
  if (!staged) {
    await git.run(args, { input });
    return;
  }
  const indexArgs = ["apply", "--cached", "--whitespace=nowarn"];
  await git.run([...indexArgs, "--reverse"], { input: staged });
  try {
    await git.run(args, { input });
  } catch (error) {
    // 工作树写入失败时恢复原暂存补丁，避免留下意外的取消暂存。
    try {
      await git.run([...indexArgs, "--check"], { input: staged });
      await git.run(indexArgs, { input: staged });
    } catch (restoreError) {
      throw Error(
        "Could not restore staged changes: " + String(restoreError) + " · " + String(error),
      );
    }
    throw error;
  }
}
