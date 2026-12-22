import type { Change } from "../../git/parse";
import type { DiffHunk } from "nsh/base";
import { matchingChanges } from "./search";

export type DiffPart = { file: Change; patch: string };

// 仅用于渲染。两份真实补丁以独立的文件索引进入同一个原生滚动视图，写入时仍使用原补丁。
export function combinedPatch(parts: DiffPart[]) {
  return parts
    .map(({ patch, file }, i) => {
      const name = `gitui-${i}-${file.source}`;
      const lines = patch.split("\n");
      const first = lines.findIndex((line) => line.startsWith("@@ "));
      const display = lines
        .map((line, n) => {
          if (n === 0 && line.startsWith("diff --git ")) return `diff --git a/${name} b/${name}`;
          if (first >= 0 && n < first && line.startsWith("--- ") && line !== "--- /dev/null")
            return `--- a/${name}`;
          if (first >= 0 && n < first && line.startsWith("+++ ") && line !== "+++ /dev/null")
            return `+++ b/${name}`;
          return line;
        })
        .join("\n");
      return display.endsWith("\n") ? display : display + "\n";
    })
    .join("");
}

export function matchingCombinedChanges(parts: DiffPart[], query: string, hunks: DiffHunk[]) {
  return parts.flatMap((part, file) =>
    matchingChanges(
      part.patch,
      query,
      hunks.filter((h) => h.file === file).map((h) => ({ ...h, file: 0 })),
    ),
  );
}
