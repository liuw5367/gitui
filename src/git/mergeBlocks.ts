import { mergeIndependent } from "./mergeEdits";
import { previewLimit } from "./previewLimit";

export type PickSide = "Left" | "Right" | "Both";
export type Selection = PickSide | { text: string; automatic?: boolean } | undefined;
export type SideState = "accept" | "ignore" | "undecided";
// 逐侧接受/忽略状态。text 为手动编辑覆盖，存在时不接受侧按钮直接改写。
export type SidePicks = {
  left: SideState;
  right: SideState;
  text?: string;
  automatic?: boolean;
};

// 只有两侧都决定或存在手动文本时才有最终结果；双方忽略需由调用方明确提供祖先文本。
export function sideSelection(pick?: SidePicks): Selection {
  if (!pick) return undefined;
  if (pick.text !== undefined) return { text: pick.text, automatic: pick.automatic };
  if (pick.left === "undecided" || pick.right === "undecided") return undefined;
  if (pick.left === "accept" && pick.right === "accept") return "Both";
  if (pick.left === "accept") return "Left";
  if (pick.right === "accept") return "Right";
  return undefined;
}

export function selectionSides(selection: Selection): SidePicks {
  if (selection === undefined) return { left: "undecided", right: "undecided" };
  if (typeof selection === "object")
    return {
      left: "undecided",
      right: "undecided",
      text: selection.text,
      automatic: selection.automatic,
    };
  if (selection === "Both") return { left: "accept", right: "accept" };
  if (selection === "Left") return { left: "accept", right: "ignore" };
  return { left: "ignore", right: "accept" };
}

// 忽略一侧不会替另一侧做决定，也不会覆盖手动编辑内容。
export function chooseSide(
  pick: SidePicks | undefined,
  side: "left" | "right",
  state: "accept" | "ignore",
): SidePicks {
  const base = pick ?? { left: "undecided", right: "undecided" };
  if (base.text !== undefined) return base;
  return { ...base, [side]: state };
}
export type MergeDraft = {
  remaining?: number;
  text: string;
  stages: string;
  index: number;
  picks: (SidePicks | undefined)[];
  full?: string;
  spans?: { start: number; end: number; manual: boolean; reliable: boolean; reviewed?: boolean }[];
};
export type Block = {
  start: number;
  end: number;
  base?: string;
  left: string;
  right: string;
  line: number;
};
export type MergeSource = { text: string; pathHeader: string; blocks: Block[] };

const markerPrefixes = ["<<<<<<<", "|||||||", "=======", ">>>>>>>"];

export function hasConflictMarkers(text: string) {
  return markerPrefixes.some((prefix) => text.startsWith(prefix) || text.includes("\n" + prefix));
}

// 未决定的祖先内容和手工编辑都不能仅凭正文没有标记就推断为已解决。
export function resultSelection(
  pick: SidePicks | undefined,
  span: NonNullable<MergeDraft["spans"]>[number] | undefined,
  text: string,
): Selection {
  if (!span) return;
  if (!span.reliable || span.manual) {
    if (!span.reviewed) return;
    return { text: text.slice(span.start, span.end) };
  }
  return sideSelection(pick);
}

export function unresolvedBlocks(
  source: MergeSource,
  picks: MergeDraft["picks"],
  spans: NonNullable<MergeDraft["spans"]>,
  text: string,
) {
  return source.blocks.filter((_, i) => resultSelection(picks[i], spans[i], text) === undefined)
    .length;
}

// 从 Git 对空文件的新增补丁还原工作区正文。保留原始行尾和 Git 已转义的路径。
export function addedText(patch: string) {
  if (patch.includes("\uFFFD") || patch.includes("\0") || previewLimit(patch)) return;
  const lines = patch.split("\n");
  const header = lines.findIndex((row) => row === "--- /dev/null");
  if (
    header < 0 ||
    !lines[header + 1]?.startsWith("+++ ") ||
    !lines[header + 2]?.startsWith("@@ -0,0 +1")
  )
    return;
  const pathHeader = lines[header + 1].slice(4);
  if (lines.pop() !== "") return;
  const ending = lines.at(-1)?.startsWith("\\ ") ? "" : "\n";
  if (!ending) lines.pop();
  const first = header + 3,
    count = lines.length - first;
  if (lines[header + 2] !== "@@ -0,0 +1" + (count === 1 ? "" : "," + count) + " @@") return;
  // 复用拆分补丁的数组，避免同时保留正文切片和去掉前缀后的第二份行数组。
  for (let i = first; i < lines.length; i++) {
    if (!lines[i].startsWith("+")) return;
    lines[i - first] = lines[i].slice(1);
  }
  lines.length = count;
  const text = lines.join("\n") + ending;
  return { pathHeader, text };
}

export function mergeSource(patch: string): MergeSource | undefined {
  const data = addedText(patch);
  if (!data) return;
  return parseMergeText(data.text, data.pathHeader);
}

export function parseMergeText(text: string, pathHeader: string): MergeSource | undefined {
  const blocks: Block[] = [];
  let start = -1,
    left = -1,
    base = -1,
    baseStart = -1,
    middle = -1,
    right = -1,
    line = 0,
    offset = 0;
  for (let index = 0; offset < text.length; index++) {
    const end = text.indexOf("\n", offset);
    const next = end < 0 ? text.length : end + 1;
    // 普通行只推进位置，三栏大文件不再为每行分配字符串。
    if (!markerPrefixes.some((prefix) => text.startsWith(prefix, offset))) {
      offset = next;
      continue;
    }
    const raw = text.slice(offset, end < 0 ? text.length : end);
    const mark = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    // 仅接受行首的标准七字符标记。嵌套或缺失标记时交给手动解决。
    if (mark.startsWith("<<<<<<< ")) {
      if (start !== -1) return;
      start = offset;
      left = next;
      line = index + 1;
    } else if (mark.startsWith("||||||| ")) {
      if (start < 0 || base >= 0 || middle >= 0) return;
      base = offset;
      baseStart = next;
    } else if (mark === "=======") {
      if (start < 0 || middle >= 0) return;
      middle = offset;
      right = next;
    } else if (mark.startsWith(">>>>>>> ")) {
      if (right < 0) return;
      blocks.push({
        start,
        end: next,
        left: text.slice(left, base < 0 ? middle : base),
        right: text.slice(right, offset),
        base: base < 0 ? undefined : text.slice(baseStart, middle),
        line,
      });
      start = left = base = middle = right = -1;
    } else return;
    offset = next;
  }
  if (start === -1 && blocks.length) return { text, pathHeader, blocks };
}

export function blockResult(source: MergeSource, i: number, pick: Selection) {
  const b = source.blocks[i];
  if (typeof pick === "object") return pick.text;
  switch (pick) {
    case "Left":
      return b.left;
    case "Right":
      return b.right;
    case "Both":
      return b.left + b.right;
    default:
      return b.base ?? source.text.slice(b.start, b.end);
  }
}
export function assemble(source: MergeSource, picks: Selection[]) {
  let offset = 0;
  const parts: string[] = [];
  source.blocks.forEach((block, i) => {
    parts.push(source.text.slice(offset, block.start), blockResult(source, i, picks[i]));
    offset = block.end;
  });
  return parts.join("") + source.text.slice(offset);
}

// 在已拼接的文本中定位结果，按实际换行推进，不能继续使用原冲突标记的行号。
export function resultRanges(source: MergeSource, picks: Selection[]) {
  let offset = 0,
    line = 0,
    column = 0;
  function advance(text: string) {
    const rows = text.split("\n");
    line += rows.length - 1;
    column = (rows.length === 1 ? column : 0) + rows[rows.length - 1].length;
  }
  return source.blocks.map((block, i) => {
    advance(source.text.slice(offset, block.start));
    const start = { line, column },
      value = blockResult(source, i, picks[i]);
    advance(value);
    offset = block.end;
    return { start, end: { line, column }, empty: !value };
  });
}

function patchLines(text: string, prefix: string) {
  if (!text) return { count: 0, body: "" };
  const rows = text.split("\n");
  const ending = text.endsWith("\n");
  if (ending) rows.pop();
  const body =
    rows.map((row) => prefix + row + "\n").join("") +
    (ending ? "" : "\\ No newline at end of file\n");
  return { count: rows.length, body };
}

export function mergePatch(source: MergeSource, picks: Selection[], full?: string) {
  if (source.blocks.some((_, i) => !picks[i])) throw Error("Resolve every conflict first.");
  const result = full ?? assemble(source, picks);
  if (
    result
      .split("\n")
      .some((line) =>
        ["<<<<<<<", "|||||||", "=======", ">>>>>>>"].some((prefix) => line.startsWith(prefix)),
      )
  )
    throw Error("Remove conflict markers first.");
  return replacementPatch(source, result);
}

export function replacementPatch(source: { text: string; pathHeader: string }, result: string) {
  if (
    result.includes("\0") ||
    result.includes("\uFFFD") ||
    result.length > 2097152 ||
    previewLimit(result)
  )
    throw Error("Cannot safely write this text.");
  const old = patchLines(source.text, "-"),
    next = patchLines(result, "+");
  return (
    "--- " +
    source.pathHeader +
    "\n+++ " +
    source.pathHeader +
    "\n@@ -" +
    (old.count ? 1 : 0) +
    "," +
    old.count +
    " +" +
    (next.count ? 1 : 0) +
    "," +
    next.count +
    " @@\n" +
    old.body +
    next.body
  );
}

// 人工修改了块外正文时，使用两侧索引中相同的上下文定位祖先，不把旧上下文写回结果。
// 只接受完整行、唯一且顺序一致的匹配。限制扫描次数，避免大文件反复全文检索。
function stageGaps(blocks: Block[], text: string, side: "left" | "right") {
  if (blocks.length * text.length > 16000000) return;
  const gaps: string[] = [];
  let pos = 0;
  for (const block of blocks) {
    const part = block[side];
    if (!part) return;
    const start = text.indexOf(part, pos);
    if (
      start < 0 ||
      (start > 0 && text[start - 1] !== "\n") ||
      text.lastIndexOf(part) !== start ||
      text.indexOf(part) !== start
    )
      return;
    gaps.push(text.slice(pos, start));
    pos = start + part.length;
  }
  gaps.push(text.slice(pos));
  return gaps;
}

export function recoverBase(source: MergeSource, original: string, left?: string, right?: string) {
  const { blocks, text } = source;
  if (!blocks.length || blocks.some((b) => b.base !== undefined)) return;
  let gaps = [
    text.slice(0, blocks[0].start),
    ...blocks.map((b, i) => text.slice(b.end, blocks[i + 1]?.start)),
  ];
  if (
    left !== undefined &&
    right !== undefined &&
    (assemble(
      source,
      blocks.map(() => "Left"),
    ) !== left ||
      assemble(
        source,
        blocks.map(() => "Right"),
      ) !== right)
  ) {
    const a = stageGaps(blocks, left, "left"),
      b = stageGaps(blocks, right, "right");
    if (a && b && a.every((gap, i) => gap === b[i])) gaps = a;
    else return;
  }
  const prefix = gaps[0];
  if (!original.startsWith(prefix)) return;
  const bases: string[] = [];
  let pos = prefix.length;
  for (let i = 0; i < blocks.length; i++) {
    const gap = gaps[i + 1];
    const last = i === blocks.length - 1;
    const end = last ? original.length - gap.length : original.indexOf(gap, pos);
    if (
      end < pos ||
      !original.startsWith(gap, end) ||
      (end > 0 && gap && original[end - 1] !== "\n")
    )
      return;
    if (!last && (!gap || original.indexOf(gap, end + 1) >= 0)) return;
    bases.push(original.slice(pos, end));
    pos = end + gap.length;
  }
  blocks.forEach((block, i) => (block.base = bases[i]));
}

export function autoPick(b: Block): Selection {
  const auto = (text: string) => ({ text, automatic: true });
  if (b.left === b.right) return auto(b.left);
  if (b.base === undefined) return;
  if (b.base === b.left) return auto(b.right);
  if (b.base === b.right) return auto(b.left);
  const text = mergeIndependent(b.base, b.left, b.right);
  if (text !== undefined) return auto(text);
}
