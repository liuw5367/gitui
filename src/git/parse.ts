// 只接受 Git 已解析的完整 SHA-1 或 SHA-256 对象名，拒绝缩写、修订表达式和多行输入。
export function fullObjectId(value: string) {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
}

export type Source = "index" | "work" | "untracked" | "conflict" | "commit";
export interface Change {
  /** 仅文件树分组副本使用，Git 操作仍按原始路径和来源识别。 */
  listSlice?: string;
  range?: import("./range").Range;
  baseline?: string;
  netRecreated?: boolean;
  revision?: Commit;
  object?: string;
  mode?: string;
  submodule?: boolean;
  path: string;
  oldPath?: string;
  status: string;
  source: Source;
  added?: number;
  deleted?: number;
  binary?: boolean;
}
export interface Commit {
  historicalPath?: string;
  sha: string;
  parents: string[];
  title: string;
  author: string;
  email: string;
  committer: string;
  authored: number;
  time: number;
}

export const format = "%H%x00%P%x00%an%x00%ae%x00%cn%x00%at%x00%ct%x00%s";
export function commits(data: string): Commit[] {
  const parts = data.split("\0");
  const result: Commit[] = [];
  for (let i = 0; i + 7 < parts.length; i += 8) {
    const [sha, parents, author, email, committer, authored, time, title] = parts.slice(i, i + 8);
    result.push({
      sha,
      parents: parents.split(" ").filter(Boolean),
      author,
      email,
      committer,
      authored: Number(authored),
      time: Number(time),
      title: title || "(untitled)",
    });
  }
  return result;
}

// porcelain v1 -z 的重命名记录先给新路径，随后才是旧路径。XY 两列分别代表暂存和未暂存。
export function status(data: string) {
  const out: Change[] = [];
  const parts = data.split("\0");
  for (let i = 0; i < parts.length && parts[i]; i++) {
    const line = parts[i],
      xy = line.slice(0, 2),
      path = line.slice(3);
    const oldPath = xy.includes("R") || xy.includes("C") ? parts[++i] : undefined;
    if (xy === "??") out.push({ path, status: "?", source: "untracked" });
    else if (xy.includes("U") || xy === "AA" || xy === "DD")
      out.push({ path, status: "U", source: "conflict" });
    else {
      if (xy[0] !== " ") out.push({ path, status: xy[0], oldPath, source: "index" });
      if (xy[1] !== " ")
        out.push({
          path,
          status: xy[1],
          source: "work",
          oldPath: xy[1] === "R" || xy[1] === "C" ? oldPath : undefined,
        });
    }
  }
  return out;
}

export function changedPaths(data: string) {
  const out: Change[] = [];
  const parts = data.split("\0");
  for (let i = 0; parts[i]; i++) {
    const status = parts[i][0];
    const oldPath = status === "R" || status === "C" ? parts[++i] : undefined;
    out.push({ source: "commit", path: parts[++i], oldPath, status });
  }
  return out;
}

export function withStats(files: Change[], data: string) {
  const stats = new Map<string, Partial<Change>>();
  const records = data.split("\0");
  for (let i = 0; records[i]; i++) {
    const [a, d, ...name] = records[i].split("\t");
    // 重命名的数字后是空路径、旧路径、新路径。文件名本身允许包含 Tab。
    const path = name.join("\t") || records[(i += 2)];
    stats.set(path, a === "-" ? { binary: true } : { added: Number(a), deleted: Number(d) });
  }
  return files.map((f) => ({ ...f, ...stats.get(f.path) }));
}

export const shortSha = (id: string) => id.slice(0, 8);
