import { settings, type Settings } from "./store";

export function formatDate(
  seconds: number,
  detail = false,
  mode: Settings["date"] = settings().date,
  now = Date.now(),
) {
  const d = new Date(seconds * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const time = two(d.getHours()) + ":" + two(d.getMinutes());
  if (mode === "Relative" && now >= seconds * 1000) {
    const minutes = Math.floor((now - seconds * 1000) / 60000);
    const zh = settings().language === "中文";
    if (minutes < 1) return zh ? "刚刚" : "Just now";
    if (minutes < 60) return minutes + (zh ? " 分钟前" : "m ago");
    if (minutes < 1440) return Math.floor(minutes / 60) + (zh ? " 小时前" : "h ago");
    return Math.floor(minutes / 1440) + (zh ? " 天前" : "d ago");
  }
  if (mode === "Compact" && !detail)
    return two(d.getMonth() + 1) + "/" + two(d.getDate()) + " " + time;
  return (
    d.getFullYear() +
    "-" +
    two(d.getMonth() + 1) +
    "-" +
    two(d.getDate()) +
    " " +
    time +
    (detail || mode === "Absolute" ? ":" + two(d.getSeconds()) : "")
  );
}
