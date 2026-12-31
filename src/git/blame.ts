import { parsePatch } from "./partial";
import type { Git } from "./executor";

export type Line = {
  sha: string;
  path?: string;
  number: number;
  original?: number;
  previous?: { sha: string; path: string };
  author: string;
  time: number;
  title: string;
  text: string;
};
export const pageSize = 200;

// Git 的行号从 1 开始，查询按固定大小的区间缓存。
export function blamePageStart(number: number) {
  return Math.floor((number - 1) / pageSize) * pageSize + 1;
}

export function startsBlameGroup(sha: string, previous?: string) {
  return sha !== previous;
}

// 文件末尾换行不对应额外的 Git 行。
export function blameLineCount(text: string) {
  if (!text) return 0;
  let count = text.endsWith("\n") ? 0 : 1;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") count++;
  return count;
}
export function blameLines(output: string) {
  const lines: Line[] = [];
  let row: Line | undefined;
  for (const part of output.split("\n")) {
    if (!row) {
      if (!part) continue;
      const [sha, original, number] = part.split(" ");
      row = {
        sha,
        original: Number(original),
        number: Number(number),
        author: "",
        time: 0,
        title: "",
        text: "",
      };
    } else if (part.startsWith("previous ")) {
      // 只按提交号后的第一个空格分隔，历史路径本身可以含空格。
      const end = part.indexOf(" ", 9);
      if (end > 9) row.previous = { sha: part.slice(9, end), path: part.slice(end + 1) };
    } else if (part.startsWith("author ")) row.author = part.slice(7);
    else if (part.startsWith("author-time ")) row.time = Number(part.slice(12));
    // Git 对带控制字符的路径使用带引号的转义形式，无法直接对应时回退到当前文件名。
    else if (part.startsWith("filename ") && !part.startsWith('filename "'))
      row.path = part.slice(9);
    else if (part.startsWith("summary ")) row.title = part.slice(8);
    else if (part.startsWith("\t")) {
      row.text = part.slice(1);
      if (row.text.includes("\0") || row.text.includes("\uFFFD") || row.text.length > 32768)
        throw Error("Cannot annotate binary, non-UTF-8 or oversized lines.");
      lines.push(row);
      row = undefined;
    }
  }
  if (row) throw Error("Incomplete blame data.");
  return lines;
}

export type LineChange = { lines: string[]; parentLine?: number };
export async function lineChange(git: Git, line: Line): Promise<LineChange> {
  if (!line.previous) return { lines: ["+" + line.text] };
  if (!line.path || line.previous.path.startsWith('"') || !line.original)
    throw Error("Line diff unavailable");
  const patch = await git.run(
    [
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--unified=0",
      line.previous.sha + ":" + line.previous.path,
      line.sha + ":" + line.path,
    ],
    { limit: 2097152 },
  );
  const block = parsePatch(patch).blocks.find((b) =>
    b.lines.some((l) => l.after === line.original),
  );
  if (!block) throw Error("Line diff unavailable");
  const old = block.lines.filter((l) => l.before !== undefined);
  const index = block.lines
    .filter((l) => l.after !== undefined)
    .findIndex((l) => l.after === line.original);
  // 多行替换以块内相对位置定位，纯新增行没有可继续追溯的旧行。
  return { lines: block.lines.map((l) => l.raw), parentLine: old[index]?.before };
}

export async function blame(git: Git, sha: string, path: string, start: number) {
  const raw = await git.run(
    [
      "blame",
      "--line-porcelain",
      "--no-textconv",
      "-L",
      start + ",+" + (pageSize + 1),
      sha,
      "--",
      path,
    ],
    { limit: 2097152 },
  );
  return blameLines(raw);
}

// 优先匹配光标所在的未改动前缀或后缀。中间修改区找最近的同文行，新增行回退到相邻位置。
export function blamePosition(head: string, cursor: { line: number; text: string }) {
  const count = blameLineCount(head);
  const fallback = Math.max(1, Math.min(count, cursor.line));
  if (!count || cursor.text === head) return fallback;
  const before = head.split("\n"),
    after = cursor.text.split("\n");
  const i = cursor.line - 1;
  if (i >= blameLineCount(cursor.text)) return fallback;
  let start = 0;
  while (start <= i && start < count && before[start] === after[start]) start++;
  if (start > i) return cursor.line;
  let end = before.length - 1,
    j = after.length - 1;
  while (j >= i && end >= start && before[end] === after[j]) {
    end--;
    j--;
  }
  if (j < i) return Math.min(count, end + 2);
  let best = fallback,
    distance = Infinity;
  for (let k = start; k <= end && k < count; k++) {
    if (before[k] === after[i] && Math.abs(k - i) < distance) {
      best = k + 1;
      distance = Math.abs(k - i);
    }
  }
  return best;
}
