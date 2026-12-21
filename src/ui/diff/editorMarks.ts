// 只对齐附近的相同行，避免在打字时计算整份文件的最短编辑距离。
export function editorMarks(base: string, value: string) {
  const marks: { line: number; kind: "positive" | "modified" | "negative" }[] = [];
  if (base === value) return marks;
  const a = base.split("\n"),
    b = value.split("\n");
  let i = 0,
    j = 0;
  while ((i < a.length || j < b.length) && marks.length < 500) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    let kind: "positive" | "modified" | "negative" = "modified";
    if (i === a.length) kind = "positive";
    else if (j === b.length) kind = "negative";
    else
      for (let d = 1; d <= 24; d++) {
        if (a[i + d] === b[j + d] && i + d < a.length) break;
        if (a[i] === b[j + d]) {
          kind = "positive";
          break;
        }
        if (a[i + d] === b[j]) {
          kind = "negative";
          break;
        }
      }
    const line = Math.min(j, b.length - 1);
    if (kind !== "negative" || marks.at(-1)?.line !== line) marks.push({ line, kind });
    if (kind !== "positive") i++;
    if (kind !== "negative") j++;
  }
  return marks;
}
