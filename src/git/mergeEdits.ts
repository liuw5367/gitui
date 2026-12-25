// 行区间统一相对祖先，保留分隔符，避免重建时增加末尾换行。
type Edit = { start: number; end: number; text: string };
function lines(text: string) {
  if (!text) return [];
  const rows = text.split("\n");
  if (text.endsWith("\n")) rows.pop();
  return rows.map((row, i) => row + (i < rows.length - 1 || text.endsWith("\n") ? "\n" : ""));
}

function unique(rows: string[]) {
  const index = new Map<string, number>();
  rows.forEach((row, i) => index.set(row, index.has(row) ? -1 : i));
  return index;
}

// 仅用双方唯一且顺序不变的公共行定位。重复行或移动造成歧义时放弃自动决定。
function edits(base: string[], rows: string[]): Edit[] | undefined {
  const before = unique(base),
    after = unique(rows);
  const out: Edit[] = [];
  let start = 0,
    next = 0;
  for (let i = 0; i <= base.length; i++) {
    const j = i === base.length ? rows.length : after.get(base[i]);
    if (j === undefined) continue;
    if (j < next || (i < base.length && before.get(base[i]) !== i)) return;
    if (i !== start || j !== next) out.push({ start, end: i, text: rows.slice(next, j).join("") });
    start = i + 1;
    next = j + 1;
  }
  return out;
}

function combine(base: string[], changes: Edit[]) {
  const parts: string[] = [];
  let pos = 0,
    previous: Edit | undefined;
  for (const edit of changes.sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (
      previous &&
      edit.start === previous.start &&
      edit.end === previous.end &&
      edit.text === previous.text
    )
      continue;
    // 共享插入点的先后顺序无法推断，删除与修改重叠也必须由用户决定。
    if (edit.start < pos || edit.start === previous?.start) return;
    parts.push(base.slice(pos, edit.start).join(""), edit.text);
    pos = edit.end;
    previous = edit;
  }
  return parts.join("") + base.slice(pos).join("");
}

export function mergeIndependent(base: string, left: string, right: string) {
  const original = lines(base);
  const a = edits(original, lines(left)),
    b = edits(original, lines(right));
  if (a && b) return combine(original, [...a, ...b]);
}

// 只建议单行内两个分离的连续修改，按 Unicode 码点切分，交给用户复核。
export function simpleCandidate(b: { base?: string; left: string; right: string }) {
  if (
    b.base === undefined ||
    !b.base ||
    Math.max(b.base.length, b.left.length, b.right.length) > 8192
  )
    return;
  if ([b.base, b.left, b.right].some((s) => !s || s.slice(0, -1).includes("\n"))) return;
  const original = Array.from(b.base);
  function change(value: string) {
    const rows = Array.from(value);
    let start = 0,
      end = original.length,
      last = rows.length;
    while (start < end && original[start] === rows[start]) start++;
    while (end > start && last > start && original[end - 1] === rows[last - 1]) {
      end--;
      last--;
    }
    return { start, end, text: rows.slice(start, last).join("") };
  }
  if (b.base === b.left || b.base === b.right || b.left === b.right) return;
  const a = change(b.left),
    c = change(b.right);
  if (a.end >= c.start && c.end >= a.start) return;
  return combine(original, [a, c]);
}
