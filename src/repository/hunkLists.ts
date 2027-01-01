import { changed, parsePatch } from "../git/partial";
import type { Part } from "../git/commitParts";

// 存储中不保留补丁原文。指纹仅用于分组，真正提交仍逐字校验预览。
export type Assignment = { path: string; branch: string; key: string; list: string };
export type Split = {
  preview: string;
  context: number;
  groups: Map<string, number[]>;
  total: number;
};

// 分组只统计分配给该列表的增删行，避免同一文件跨列表时重复计数。
export function splitCounts(split: Split) {
  const lines = new Map(
    parsePatch(split.preview).blocks.flatMap((block) =>
      block.lines.map((line) => [line.id, line.raw[0]] as const),
    ),
  );
  return new Map(
    [...split.groups].map(([list, ids]) => [
      list,
      {
        added: ids.filter((id) => lines.get(id) === "+").length,
        deleted: ids.filter((id) => lines.get(id) === "-").length,
      },
    ]),
  );
}
function fingerprint(text: string) {
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return text.length + "." + (a >>> 0) + "." + (b >>> 0);
}

// 连续增删构成一个修改块，不使用行号或 Git 的上下文行数作为身份。
export function segments(preview: string) {
  const runs: { ids: number[]; key: string }[] = [];
  for (const block of parsePatch(preview).blocks) {
    let ids: number[] = [],
      text = "";
    function flush() {
      if (ids.length) runs.push({ ids, key: fingerprint(text) });
      ids = [];
      text = "";
    }
    for (const line of block.lines) {
      if (!changed(line)) {
        flush();
        continue;
      }
      ids.push(line.id);
      text += line.raw + "\n";
    }
    flush();
  }
  const seen = new Set<string>(),
    duplicates = new Set<string>();
  for (const r of runs) {
    if (seen.has(r.key)) duplicates.add(r.key);
    seen.add(r.key);
  }
  return runs.map((r) => ({ ...r, unique: !duplicates.has(r.key) }));
}
export function partition(preview: string, context: number, owner: string, saved: Assignment[]) {
  const groups = new Map<string, number[]>(),
    kept: Assignment[] = [];
  const byKey = new Map(saved.map((a) => [a.key, a]));
  let total = 0;
  for (const run of segments(preview)) {
    const entry = run.unique ? byKey.get(run.key) : undefined;
    if (entry && entry.list !== owner) kept.push(entry);
    const list = entry?.list ?? owner;
    const ids = groups.get(list) ?? [];
    for (const id of run.ids) ids.push(id);
    total += run.ids.length;
    groups.set(list, ids);
  }
  return { split: { preview, context, groups, total }, kept };
}

export function selectedLines(split: Split, checked: boolean, part?: Part) {
  if (!checked) return new Set<number>();
  if (part) return new Set(part.preview === split.preview ? part.ids : []);
  return new Set([...split.groups.values()].flat());
}
