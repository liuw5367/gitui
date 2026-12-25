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

// 只有两侧都决定或存在手动文本时才有最终结果；双方都忽略得到空文本。
export function sideSelection(pick?: SidePicks): Selection {
  if (!pick) return undefined;
  if (pick.text !== undefined) return { text: pick.text, automatic: pick.automatic };
  if (pick.left === "undecided" || pick.right === "undecided") return undefined;
  if (pick.left === "accept" && pick.right === "accept") return "Both";
  if (pick.left === "accept") return "Left";
  if (pick.right === "accept") return "Right";
  return { text: "" };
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
  text: string;
  stages: string;
  index: number;
  picks: (SidePicks | undefined)[];
  full?: string;
  spans?: { start: number; end: number; manual: boolean; reliable: boolean }[];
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
  return text.split("\n").some((line) => markerPrefixes.some((prefix) => line.startsWith(prefix)));
}

// 块区间因跨块编辑不可靠时，按全文仍存在的冲突标记数量估算未解决块，避免状态与已清理的正文不一致。
export function unresolvedBlocks(
  source: MergeSource,
  picks: (SidePicks | undefined)[],
  spans: { start: number; end: number; manual: boolean; reliable: boolean }[],
  text: string,
) {
  if (spans.some((span) => !span.reliable)) {
    const markers = text.split("\n").filter((line) => line.startsWith("<<<<<<<")).length;
    return Math.min(source.blocks.length, markers);
  }
  return source.blocks.filter((_, i) => {
    if (sideSelection(picks[i]) !== undefined) return false;
    const span = spans[i];
    return !(span && span.manual && !hasConflictMarkers(text.slice(span.start, span.end)));
  }).length;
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
  const body = lines.slice(header + 3);
  if (lines[header + 2] !== "@@ -0,0 +1" + (body.length === 1 ? "" : "," + body.length) + " @@")
    return;
  if (body.some((row) => !row.startsWith("+"))) return;
  const text = body.map((row) => row.slice(1)).join("\n") + ending;
  return { pathHeader, text };
}

export function mergeSource(patch: string): MergeSource | undefined {
  const data = addedText(patch);
  if (!data) return;
  const { pathHeader, text } = data;
  const blocks: Block[] = [];
  let start = -1,
    left = -1,
    base = -1,
    baseStart = -1,
    middle = -1,
    right = -1,
    line = 0,
    offset = 0;
  for (const [index, raw] of text.split("\n").entries()) {
    const mark = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const next = Math.min(text.length, offset + raw.length + 1);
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
    } else if (
      ["<<<<<<<", "|||||||", "=======", ">>>>>>>"].some((prefix) => mark.startsWith(prefix))
    )
      return;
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
      return source.text.slice(b.start, b.end);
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
  if (full === undefined && source.blocks.some((_, i) => !picks[i]))
    throw Error("Resolve every conflict first.");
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

// 普通 merge 标记不带祖先。只有用相同行数切分且所有块外内容逐字匹配时才恢复基线。
export function recoverBase(source: MergeSource, original: string) {
  const blocks = source.blocks;
  if (
    blocks.some(
      (b) => b.base !== undefined || b.left.split("\n").length !== b.right.split("\n").length,
    )
  )
    return;
  const bases: string[] = [];
  let start = 0,
    pos = 0;
  for (const b of blocks) {
    const before = source.text.slice(start, b.start);
    if (!original.startsWith(before, pos)) return;
    pos += before.length;
    const left = pos;
    const count = b.left.split("\n").length - 1;
    for (let i = 0; i < count; i++) {
      const end = original.indexOf("\n", pos);
      if (end < 0) return;
      pos = end + 1;
    }
    bases.push(original.slice(left, pos));
    start = b.end;
  }
  if (original.slice(pos) !== source.text.slice(start)) return;
  blocks.forEach((b, i) => (b.base = bases[i]));
}

// 仅合并双方相同或只有一方改过的行。插删错位和同一行的两种修改交给用户。
export function autoPick(b: Block): Selection {
  const auto = (text: string) => ({ text, automatic: true });
  if (b.left === b.right) return auto(b.left);
  if (b.base === undefined) return;
  if (b.base === b.left) return auto(b.right);
  if (b.base === b.right) return auto(b.left);
  const base = b.base.split("\n"),
    left = b.left.split("\n"),
    right = b.right.split("\n");
  if (left.length !== base.length || right.length !== base.length) return;
  const result: string[] = [];
  for (let i = 0; i < base.length; i++) {
    if (left[i] === right[i] || base[i] === right[i]) result.push(left[i]);
    else if (base[i] === left[i]) result.push(right[i]);
    else return;
  }
  return auto(result.join("\n"));
}
