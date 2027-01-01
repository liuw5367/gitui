import { GitFailure, type Git } from "./executor";
import { paths } from "./write";

export interface SearchOptions {
  query: string;
  folder: string;
  extension: string;
  matchCase: boolean;
  word: boolean;
  untracked: boolean;
}
export interface SearchHit {
  path: string;
  line: number;
  column: number;
  match: string;
  before: string;
  after: string;
  context: { line: number; text: string }[];
}

// Git 的列号从 1 开始，单位是 UTF-8 字节。原生编辑器使用从 0 开始的 UTF-16 偏移。
function offset(text: string, bytes: number) {
  let index = 0;
  for (const char of text) {
    if (bytes <= 0) break;
    const n = char.codePointAt(0)!;
    bytes -= n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
    index += char.length;
  }
  return index;
}

export async function searchRepository(git: Git, options: SearchOptions) {
  const { query, matchCase, word, untracked } = options;
  const raw = options.folder.trim();
  const folder = raw.endsWith("/") ? raw.slice(0, -1) : raw;
  if (raw === "/") throw Error("Unsupported Git path");
  if (folder) paths([{ path: folder, status: "", source: "work" }]);
  if (!query || query.length > 4096 || query.includes("\n") || query.includes("\0"))
    throw Error("Invalid search text");
  const pattern = options.extension.trim().toLowerCase();
  const ext = pattern.startsWith("*.") ? pattern.slice(1) : pattern;
  const suffix = ext && !ext.startsWith(".") ? "." + ext : ext;
  const hits: SearchHit[] = [];
  let tail = "",
    limited = false;
  // 只保留相邻两行。重叠的命中共用上下文行，移动选择无需再读文件。
  let previous: SearchHit["context"] = [];
  let lastPath: string | undefined;
  function record(path: string, line: number, text: string, byteColumn: number | null) {
    if (path !== lastPath || previous.at(-1)?.line !== line - 1) previous = [];
    lastPath = path;
    if (!path.toLowerCase().endsWith(suffix)) return;
    const row = { line, text: text.slice(0, 240).trimEnd() };
    for (let i = hits.length - 1; i >= 0 && i >= hits.length - 2; i--) {
      const hit = hits[i];
      if (hit.path !== path || line - hit.line > 2) break;
      hit.context.push(row);
    }
    if (byteColumn !== null) {
      if (hits.length === 1000) {
        limited = true;
        throw Error("Search result limit");
      }
      const column = offset(text, byteColumn - 1);
      hits.push({
        path,
        line,
        column,
        match: text.slice(column, column + query.length),
        before: text.slice(Math.max(0, column - 30), column),
        after: text.slice(column + query.length, column + query.length + 120).trimEnd(),
        context: [...previous, row],
      });
    }
    previous = [...previous.slice(-1), row];
  }
  // 文件名可含换行。-z 下路径和行号以 NUL 结束，只有命中行另带一列字节位置。
  function chunk(data: string) {
    if (limited) return;
    tail += data;
    let start = 0;
    while (start < tail.length) {
      const a = tail.indexOf("\0", start);
      if (a < 0) break;
      const b = tail.indexOf("\0", a + 1);
      if (b < 0) break;
      const end = tail.indexOf("\n", b + 1);
      if (end < 0) break;
      // Git 在不连续的上下文块间输出独立的 -- 行。
      const separator =
        lastPath !== undefined &&
        tail.startsWith("--\n", start) &&
        tail.slice(start, a) !== lastPath;
      const path = tail.slice(start + (separator ? 3 : 0), a);
      const data = tail.slice(b + 1, end);
      const c = data.indexOf("\0");
      record(
        path,
        Number(tail.slice(a + 1, b)),
        data.slice(c + 1),
        c < 0 ? null : Number(data.slice(0, c)),
      );
      start = end + 1;
    }
    tail = tail.slice(start);
    if (tail.length > 2097152) throw Error("Line exceeds preview limit");
  }
  try {
    await git.run(
      [
        "grep",
        "-n",
        "-z",
        "--column",
        "-C2",
        "-I",
        "-F",
        "--no-textconv",
        "--no-recurse-submodules",
        ...(untracked ? ["--untracked"] : []),
        ...(matchCase ? [] : ["-i"]),
        ...(word ? ["-w"] : []),
        "-e",
        query,
        "--",
        ...(folder ? [folder] : []),
      ],
      { chunk },
    );
  } catch (e) {
    if (!limited && !(e instanceof GitFailure && e.code === 1)) throw e;
  }
  return { hits, limited };
}
