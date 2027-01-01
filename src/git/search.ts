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
  // 文件名允许制表符和换行。先读三个 NUL 分隔字段，再查找内容行末。
  function chunk(data: string) {
    if (limited) return;
    tail += data;
    let start = 0;
    while (start < tail.length) {
      const a = tail.indexOf("\0", start);
      if (a < 0) break;
      const b = tail.indexOf("\0", a + 1);
      if (b < 0) break;
      const c = tail.indexOf("\0", b + 1);
      if (c < 0) break;
      const end = tail.indexOf("\n", c + 1);
      if (end < 0) break;
      const path = tail.slice(start, a);
      if (path.toLowerCase().endsWith(suffix)) {
        if (hits.length === 1000) {
          limited = true;
          throw Error("Search result limit");
        }
        const text = tail.slice(c + 1, end);
        const column = offset(text, Number(tail.slice(b + 1, c)) - 1);
        hits.push({
          path,
          line: Number(tail.slice(a + 1, b)),
          column,
          match: text.slice(column, column + query.length),
          // 以 Git 返回的首个命中为准，避免全词搜索高亮前面不符合条件的子串。
          before: text.slice(Math.max(0, column - 30), column).trimStart(),
          after: text.slice(column + query.length, column + query.length + 120).trimEnd(),
        });
      }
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
