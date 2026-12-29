import type { Line } from "../../git/blame";
import { shortSha } from "../../git/parse";
import { formatDate } from "../../settings/format";

// 编辑器和 Git Blame 共用提交信息的顺序与日期格式。
export function blameLabel(line: Line, path: string) {
  return [
    shortSha(line.sha),
    line.author,
    formatDate(line.time, true),
    line.title,
    line.path && line.path !== path ? line.path : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
