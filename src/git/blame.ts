import type { Git } from "./executor";

export type Line = {
  sha: string;
  path?: string;
  number: number;
  author: string;
  time: number;
  title: string;
  text: string;
};
export const pageSize = 200;
export function blameLines(output: string) {
  const lines: Line[] = [];
  let row: Line | undefined;
  for (const part of output.split("\n")) {
    if (!row) {
      if (!part) continue;
      const [sha, , number] = part.split(" ");
      row = { sha, number: Number(number), author: "", time: 0, title: "", text: "" };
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
