import type { Change } from "../../git/parse";
import { changed, parsePatch, type PartialPatch, type PatchLine } from "../../git/partial";

export type DiffPart = { file: Change; patch: string };

// 只映射在另一份补丁中没有被替换的行；补丁上下文之外按累计行数偏移。
function translate(patch: PartialPatch | undefined, number: number, reverse: boolean) {
  let delta = 0;
  for (const block of patch?.blocks ?? []) {
    const from = reverse ? "after" : "before";
    const to = reverse ? "before" : "after";
    const start = reverse ? block.next : block.old;
    const rows = block.lines.filter((line) => line[from] !== undefined);
    if (number < start || (!rows.length && number === start)) break;
    if (number < start + rows.length) return rows[number - start]?.[to];
    delta += block.lines.filter((line) => line[to] !== undefined).length - rows.length;
  }
  return number + delta;
}

export function stagingLineMap(display: PartialPatch, parts: DiffPart[]) {
  const parsed = parts.map((part) => parsePatch(part.patch));
  const staged = parsed[parts.findIndex((part) => part.file.source === "index")];
  const work = parsed[parts.findIndex((part) => part.file.source === "work")];
  const byLine = new Map<string, { part: DiffPart; id: number }[]>();
  const key = (line: PatchLine, number: number) => JSON.stringify([number, line.raw]);
  for (const [i, part] of parts.entries()) {
    if (part.file.status !== "M" || !["work", "index"].includes(part.file.source)) continue;
    for (const line of parsed[i].blocks.flatMap((block) => block.lines).filter(changed)) {
      const stagedSide = part.file.source === "index";
      const number =
        line.before !== undefined
          ? stagedSide
            ? line.before
            : translate(staged, line.before, true)
          : stagedSide
            ? translate(work, line.after!, false)
            : line.after;
      if (number === undefined) continue;
      const id = key(line, number);
      const found = byLine.get(id) ?? [];
      found.push({ part, id: line.id });
      byLine.set(id, found);
    }
  }
  return new Map(
    display.blocks
      .flatMap((block) => block.lines)
      .filter(changed)
      .flatMap((line) => {
        const found = byLine.get(key(line, line.before ?? line.after!));
        return found?.length === 1 ? [[line.id, found[0]] as const] : [];
      }),
  );
}
