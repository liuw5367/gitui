import { blockResult, type MergeSource, type Selection } from "./mergeBlocks";

// 完整结果中每个冲突块的 UTF-16 字符区间。manual 表示被用户直接改过，reliable 表示可执行块替换。
export type BlockSpan = {
  start: number;
  end: number;
  manual: boolean;
  reliable: boolean;
};

export function initialSpans(source: MergeSource, picks: Selection[]): BlockSpan[] {
  let pos = 0,
    lastEnd = 0;
  return source.blocks.map((block, i) => {
    pos += block.start - lastEnd;
    lastEnd = block.end;
    const start = pos;
    pos += blockResult(source, i, picks[i]).length;
    return { start, end: pos, manual: false, reliable: true };
  });
}

// 用最长公共前后缀定位单次连续编辑区间，避免每次输入做全文件 Diff。多光标跨块编辑按重叠块整体标记 manual。
export function trackSpans(before: string, after: string, spans: BlockSpan[]): BlockSpan[] {
  if (before === after) return spans;
  const min = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < min && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < min - prefix &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  )
    suffix++;
  const oldStart = prefix,
    oldEnd = before.length - suffix,
    newEnd = after.length - suffix,
    delta = after.length - before.length;

  function mapInside(pos: number) {
    if (pos <= oldStart) return pos;
    if (pos >= oldEnd) return pos + delta;
    const width = oldEnd - oldStart;
    return Math.min(
      newEnd,
      Math.max(oldStart, oldStart + Math.round(((pos - oldStart) * (newEnd - oldStart)) / width)),
    );
  }

  const next = spans.map((span) => {
    let start = span.start,
      end = span.end,
      manual = span.manual;
    if (oldStart === oldEnd) {
      // 纯插入：插入点在块外只平移后续块；落在块内或边界上归入该块并标为手工修改。
      if (oldStart < start) {
        start += delta;
        end += delta;
      } else if (oldStart > end) {
        // 插入点在块之后，不变。
      } else {
        end += delta;
        manual = true;
      }
    } else if (oldEnd <= start) {
      start += delta;
      end += delta;
    } else if (oldStart >= end) {
      // 编辑在块之后，区间不变。
    } else {
      start = mapInside(start);
      end = Math.max(start, mapInside(end));
      manual = true;
    }
    const reliable = span.reliable && start >= 0 && end >= start && end <= after.length;
    return { start, end, manual, reliable };
  });
  // 相邻块区间交叉说明映射已不可靠，仅停用这些块的按钮，保留全文。
  for (let i = 1; i < next.length; i++)
    if (next[i - 1].end > next[i].start) {
      next[i - 1].reliable = false;
      next[i].reliable = false;
    }
  return next;
}

export function lineColumn(text: string, offset: number) {
  const head = text.slice(0, Math.max(0, Math.min(text.length, offset))).split("\n");
  return { line: head.length - 1, column: head[head.length - 1].length };
}

// 用显式块选择替换全文中的指定区间，后续块平移，当前块不标记为手动改写。
export function replaceBlock(text: string, index: number, replacement: string, spans: BlockSpan[]) {
  const span = spans[index];
  const start = Math.max(0, Math.min(text.length, span.start)),
    end = Math.max(start, Math.min(text.length, span.end));
  const nextText = text.slice(0, start) + replacement + text.slice(end),
    delta = replacement.length - (end - start);
  const nextSpans = spans.map((item, i) => {
    if (i === index)
      return { start, end: start + replacement.length, manual: false, reliable: true };
    if (i > index) return { ...item, start: item.start + delta, end: item.end + delta };
    return item;
  });
  return { text: nextText, spans: nextSpans, range: { start, end } };
}
