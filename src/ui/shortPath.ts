// 只缩短展示值，复制、定位和悬浮提示仍使用原始路径。
export function shortPath(value: string, limit = 48) {
  const chars = Array.from(value);
  if (chars.length <= limit) return value;
  const parts = value.split("/");
  if (parts.length > 3) {
    const short = parts[0] + "/…/" + parts.slice(-2).join("/");
    if (Array.from(short).length <= limit) return short;
  }
  const start = Math.floor(limit / 3);
  return chars.slice(0, start).join("") + "…" + chars.slice(start + 1 - limit).join("");
}
