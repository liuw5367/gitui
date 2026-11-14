import { commits, format } from "./parse";
import type { Git } from "./executor";

import { historyDefaults } from "../settings/performance";
export interface HistoryQuery {
  file?: { path: string; revision: string } | null;
  text: string;
  branches?: string[];
  authors?: string[];
}

// 与默认历史使用同一拓扑顺序。只流式统计对象 ID，不保留整仓提交内容。
export async function historyOffset(git: Git, sha: string, pageSize: number) {
  let tail = "",
    position = 0,
    offset = -1;
  await git.run(["rev-list", "--topo-order", "--exclude=refs/stash", "--all", "--"], {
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
  if (offset < 0) throw Error("Target moved. Refresh and retry.");
  return offset;
}

// 将 4 到 64 位十六进制文本同时作为短或完整 SHA 搜索。
const isSha = (text: string) => /^[0-9a-f]{4,64}$/i.test(text);

function filters(query: HistoryQuery) {
  const args = (query.authors ?? []).map((author) => "--author=" + author);
  if (query.text.trim()) args.push("--grep=" + query.text.trim());
  return [
    ...args,
    ...(query.branches?.length ? query.branches : ["--exclude=refs/stash", "--all"]),
    "--",
  ];
}

export async function historyCount(git: Git, query: HistoryQuery, pinned?: string) {
  const flags = ["--fixed-strings", "--regexp-ignore-case"];
  if (!query.file && !pinned)
    return Number(await git.run(["rev-list", "--count", ...flags, ...filters(query)]));
  // 文件追踪需保留 --follow 的重命名语义。额外置顶的 SHA 若也命中消息，只计算一次。
  const scope = query.file
    ? ["--follow", query.file.revision, "--", query.file.path]
    : filters(query);
  let count = pinned ? 1 : 0,
    tail = "";
  await git.run(["log", "--no-show-signature", "--topo-order", "--format=%H", ...flags, ...scope], {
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
    "--fixed-strings",
    "--regexp-ignore-case",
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
    const hit = await commitById(git, text).catch(() => undefined);
    if (
      hit &&
      query.authors?.length &&
      !query.authors.includes(hit.author + " <" + hit.email + ">")
    )
      return { rows: page, more: result.length > pageSize };
    if (hit && query.branches?.length) {
      const refs = await git.run([
        "for-each-ref",
        "--contains=" + hit.sha,
        "--format=%(refname)",
        ...query.branches,
      ]);
      if (!refs.split("\n").some((ref) => query.branches!.includes(ref)))
        return { rows: page, more: result.length > pageSize };
    }
    if (hit && !page.some((c) => c.sha === hit.sha)) {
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
