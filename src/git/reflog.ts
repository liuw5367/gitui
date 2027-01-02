import { redactArgument } from "./commandLog";
import type { Git } from "./executor";
import { commits, format, type Commit } from "./parse";

export interface ReflogEntry {
  id: string;
  date: string;
  message: string;
  commit: Commit;
}

export function sameEntry(a: ReflogEntry, b: ReflogEntry) {
  return a.commit.sha === b.commit.sha && a.date === b.date && a.message === b.message;
}

// Git 的 ISO 本地时间带时区偏移，转换时保留该偏移对应的时间戳。
export function reflogTime(date: string) {
  const offset = date.slice(-5);
  const iso = date.slice(0, -6).replace(" ", "T") + offset.slice(0, 3) + ":" + offset.slice(3);
  return Date.parse(iso) / 1000;
}

// 搜索前编号，保留 HEAD 原始序号。%gD 使用引用移动时间，区别于提交时间。
export async function reflogPage(git: Git, offset: number, size: number, text = "") {
  const query = text.trim().toLowerCase();
  const rows: ReflogEntry[] = [];
  let index = query ? 0 : offset;
  let skip = query ? offset : 0;
  let tail = "";
  const args = [
    "log",
    "-g",
    "--no-show-signature",
    "--date=iso-local",
    "--format=" + format + "%x00%gD%x00%gs",
    "-z",
  ];
  if (!query) args.push("--skip=" + offset, "-n", String(size + 1));
  await git.run([...args, "HEAD", "--"], {
    chunk(text) {
      if (rows.length > size) return;
      const fields = (tail + text).split("\0");
      let i = 0;
      while (i + 10 < fields.length) {
        const selector = fields[i + 8];
        const id = "HEAD@{" + index++ + "}";
        const date = selector.slice(selector.indexOf("{") + 1, selector.lastIndexOf("}"));
        const message = redactArgument(fields[i + 9]);
        if (!query || [id, fields[i], date, message].some((s) => s.toLowerCase().includes(query))) {
          if (skip) skip--;
          else
            rows.push({ id, date, message, commit: commits(fields.slice(i, i + 8).join("\0"))[0] });
          if (rows.length > size) return;
        }
        i += 10;
      }
      tail = fields.slice(i).join("\0");
    },
  });
  return { rows: rows.slice(0, size), more: rows.length > size };
}
