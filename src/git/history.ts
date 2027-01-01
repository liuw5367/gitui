import { fullObjectId, commits, format } from "./parse";
import type { Git } from "./executor";

import { historyDefaults } from "../settings/performance";
export interface HistoryOptions {
  since?: string;
  until?: string;
  path?: string;
  merges?: string;
  firstParent?: boolean;
  regex?: boolean;
  matchCase?: boolean;
}
export interface ExclusiveHistory {
  from: import("./range").Endpoint;
  to: import("./range").Endpoint;
  side: "from" | "to";
}
export interface HistoryQuery {
  exclusive?: ExclusiveHistory;
  options?: HistoryOptions;
  file?: { path: string; revision: string } | null;
  text: string;
  branches?: string[];
  authors?: string[];
}

// 日期和第一父提交限制仍可展示已返回提交的父子关系。路径、类型和文字筛选可能跳过中间提交。
export function canShowHistoryGraph(query: HistoryQuery) {
  const options = query.options;
  return (
    !query.file &&
    !query.text.trim() &&
    !query.authors?.length &&
    !options?.path &&
    !options?.merges
  );
}

export class HistoryTargetMoved extends Error {
  constructor() {
    super("Target moved. Refresh and retry.");
  }
}

// 与默认历史使用同一拓扑顺序。只流式统计对象 ID，不保留整仓提交内容。
export async function historyOffset(
  git: Git,
  sha: string,
  pageSize: number,
  query: HistoryQuery = { text: "" },
) {
  let tail = "",
    position = 0,
    offset = -1;
  const scope = query.file
    ? [
        "log",
        "--no-show-signature",
        "--format=%H",
        "--topo-order",
        "--follow",
        query.file.revision,
        "--",
        query.file.path,
      ]
    : ["rev-list", "--topo-order", ...filters(query)];
  await git.run(scope, {
    chunk: (text) => {
      if (offset >= 0) return;
      const lines = (tail + text).split("\n");
      tail = lines.pop()!;
      for (const line of lines) {
        if (line === sha) {
          offset = position - (position % pageSize);
          break;
        }
        position++;
      }
    },
  });
  if (offset < 0) throw new HistoryTargetMoved();
  return offset;
}

// 将 4 到 64 位十六进制文本同时作为短或完整 SHA 搜索。
const isSha = (text: string) => /^[0-9a-f]{4,64}$/i.test(text);

// 输入仅接受本地自然日。结束日期包含当天，跨夏令时按下一天零点计算。
function boundary(value: string, end = false) {
  // 年月日须以固定宽度书写，避免 Git 将无效日期解释为相对时间。
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error("Expected YYYY-MM-DD");
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d)
    throw Error("Invalid date");
  return end ? new Date(y, m - 1, d + 1).getTime() / 1000 - 1 : date.getTime() / 1000;
}

// 手动输入可能尚未完成，避免把无效日期传给原生日历。
export function validDateRange(since: string, until: string) {
  try {
    return boundary(since) <= boundary(until, true);
  } catch {
    return false;
  }
}

export function filters(query: HistoryQuery) {
  const o = query.options ?? {};
  const scope = query.exclusive;
  if (scope && (!fullObjectId(scope.from.sha) || !fullObjectId(scope.to.sha)))
    throw Error("Invalid revision");
  // 正向与反向分别排除另一端的全部祖先，不能把分支名作为额外的正向端点。
  const revisions = scope
    ? [scope[scope.side].sha, "^" + scope[scope.side === "to" ? "from" : "to"].sha]
    : query.branches?.length
      ? query.branches
      : ["--exclude=refs/stash", "--all"];
  if (o.since && o.until && o.since > o.until) throw Error("Invalid date range");
  if (o.path && (o.path.startsWith("/") || o.path.split("/").includes("..")))
    throw Error("Use a repository-relative path");
  const args = [o.regex ? "--extended-regexp" : "--fixed-strings"];
  if (!o.matchCase) args.push("--regexp-ignore-case");
  for (const author of query.authors ?? []) {
    // 消息使用扩展正则时，作者名称里的正则特殊字符仍按普通文字匹配。
    args.push("--author=" + (o.regex ? author.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : author));
  }
  if (o.since) args.push("--since-as-filter=@" + boundary(o.since));
  if (o.until) args.push("--until=@" + boundary(o.until, true));
  if (o.merges === "Merges") args.push("--merges");
  if (o.merges === "Non-merges") args.push("--no-merges");
  if (o.firstParent) args.push("--first-parent");
  if (query.text.trim()) args.push("--grep=" + query.text.trim());
  return [...args, ...revisions, "--", ...(o.path ? [o.path] : [])];
}

export async function historyCount(git: Git, query: HistoryQuery, pinned?: string) {
  if (!query.file && !pinned)
    return Number(await git.run(["rev-list", "--count", ...filters(query)]));
  // 文件追踪需保留 --follow 的重命名语义。额外置顶的 SHA 若也命中消息，只计算一次。
  const scope = query.file
    ? ["--follow", query.file.revision, "--", query.file.path]
    : filters(query);
  let count = pinned ? 1 : 0,
    tail = "";
  await git.run(["log", "--no-show-signature", "--topo-order", "--format=%H", ...scope], {
    chunk: (text) => {
      const lines = (tail + text).split("\n");
      tail = lines.pop()!;
      for (const sha of lines) if (sha && sha !== pinned) count++;
    },
  });
  return count;
}

export async function history(
  git: Git,
  query: HistoryQuery,
  offset: number,
  pageSize = historyDefaults.pageSize,
) {
  const text = query.text.trim();
  const args = [
    "log",
    "--no-show-signature",
    "--topo-order",
    "-z",
    "--format=" + format,
    "--skip=" + offset,
    "--max-count=" + (pageSize + 1),
  ];
  if (query.file) {
    // --follow 每个提交只跟踪一条路径。Git 在首个文件名前插入换行，文件名本身的换行必须保留。
    const parts = (
      await git.run([
        ...args,
        "--follow",
        "--name-only",
        query.file.revision,
        "--",
        query.file.path,
      ])
    ).split("\0");
    const rows = [];
    for (let i = 0; i + 7 < parts.length;) {
      const c = commits(parts.slice(i, i + 8).join("\0"))[0];
      i += 8;
      if (parts[i]?.startsWith("\n")) c.historicalPath = parts[i++].slice(1);
      rows.push(c);
    }
    return { rows: rows.slice(0, pageSize), more: rows.length > pageSize };
  }
  args.push(...filters(query));
  const result = commits(await git.run(args));
  const page = result.slice(0, pageSize);
  // 至少四位十六进制字符才额外尝试用 Git 解析短提交号。
  if (!offset && isSha(text)) {
    const candidate = await commitById(git, text.toLowerCase()).catch(() => undefined);
    // 纯十六进制的同名分支也能被 Git 解析，只有对象前缀确实匹配才视为 SHA。
    const hit = candidate?.sha.startsWith(text.toLowerCase()) ? candidate : undefined;
    // SHA 只替代消息条件。首父、路径等条件需要沿相同的历史遍历判断。
    if (
      hit &&
      (query.exclusive ||
        query.authors?.length ||
        query.branches?.length ||
        (query.options && Object.values(query.options).some(Boolean)))
    ) {
      let found = false,
        tail = "";
      await git.run(["rev-list", ...filters({ ...query, text: "" })], {
        chunk: (part) => {
          if (found) return;
          const lines = (tail + part).split("\n");
          tail = lines.pop()!;
          found = lines.includes(hit.sha);
        },
      });
      if (!found) return { rows: page, more: result.length > pageSize };
    }
    if (hit) {
      const i = page.findIndex((c) => c.sha === hit.sha);
      if (i >= 0) page.splice(i, 1);
      page.unshift(hit);
      return { rows: page, more: result.length > pageSize, pinned: hit.sha };
    }
  }
  return { rows: page, more: result.length > pageSize };
}
export async function commitById(git: Git, id: string) {
  return commits(
    await git.run(["log", "--no-show-signature", "-1", "-z", "--format=" + format, id, "--"]),
  )[0];
}

// 子节点不能仅从已载入的几页推断。只在用户请求时遍历可达历史，逐行丢弃无关数据。
export async function childCommits(git: Git, sha: string) {
  let tail = "";
  const result: string[] = [];
  await git.run(["rev-list", "--children", "--exclude=refs/stash", "--all", "--"], {
    chunk: (text) => {
      const rows = (tail + text).split("\n");
      tail = rows.pop()!;
      for (const line of rows)
        if (line.startsWith(sha + " ")) result.push(...line.split(" ").slice(1));
    },
  });
  return result;
}

export async function resolveCommit(git: Git, id: string) {
  // 始终先在参数终止符后解析单个提交，文件查询只接收完整对象名。
  if (!id || id.startsWith("-") || id.includes("\0")) throw Error("Unknown commit");
  const sha = (
    await git.run(["rev-parse", "--verify", "--end-of-options", id + "^{commit}"])
  ).trim();
  // Git 可能展开多个父对象，拒绝多行和非 SHA-1/SHA-256 输出。
  if (!fullObjectId(sha)) throw Error("Unknown commit");
  return sha;
}
