type SearchRow = { title: string; keywords: string; detail: string; disabled?: boolean };
// 精确名称优先于前缀、别名和说明。相同分数沿用最近使用顺序。
export function searchActions<T extends SearchRow>(rows: T[], query: string) {
  const text = query.trim().toLowerCase();
  const words = text.split(" ").filter(Boolean);
  return rows
    .map((row) => {
      const title = row.title.toLowerCase();
      const names = (title + " " + row.keywords).toLowerCase();
      const all = names + " " + row.detail.toLowerCase();
      const score =
        title === text
          ? 0
          : title.startsWith(text)
            ? 1
            : title.includes(text)
              ? 2
              : words.every((word) => names.includes(word))
                ? 3
                : words.every((word) => all.includes(word))
                  ? 4
                  : -1;
      return { row, score };
    })
    .filter((item) => item.score >= 0)
    .sort((a, b) => Number(!!a.row.disabled) - Number(!!b.row.disabled) || a.score - b.score)
    .map((item) => item.row);
}
