import { settings, type Settings } from "./store";
import { effect, signal } from "nsh";

const relativeNow = signal(Date.now());

// 仅相对时间模式需要刷新，所有列表共用一个时钟。
export function useRelativeClock() {
  effect(() => {
    if (settings().date !== "Relative") return;
    const initial = setTimeout(() => relativeNow.set(Date.now()), 0);
    const timer = setInterval(() => relativeNow.set(Date.now()), 15000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  });
}

export function formatDate(
  seconds: number,
  detail = false,
  mode: Settings["date"] = settings().date,
  now?: number,
) {
  const d = new Date(seconds * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const time = two(d.getHours()) + ":" + two(d.getMinutes());
  const current = mode === "Relative" ? (now ?? relativeNow()) : 0;
  if (mode === "Relative" && current >= seconds * 1000) {
    const minutes = Math.floor((current - seconds * 1000) / 60000);
    const zh = settings().language === "中文";
    if (minutes < 1) return zh ? "刚刚" : "Just now";
    if (minutes < 60) return minutes + (zh ? " 分钟前" : "m ago");
    if (minutes < 1440) return Math.floor(minutes / 60) + (zh ? " 小时前" : "h ago");
    if (minutes < 7 * 1440) return Math.floor(minutes / 1440) + (zh ? " 天前" : "d ago");
    const thisYear = d.getFullYear() === new Date(current).getFullYear();
    if (zh)
      return (
        (thisYear ? "" : d.getFullYear() + "年") + (d.getMonth() + 1) + "月" + d.getDate() + "日"
      );
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    return months[d.getMonth()] + " " + d.getDate() + (thisYear ? "" : ", " + d.getFullYear());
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

// 悬停显示完整本地时间和该时刻的时区偏移。
export function formatExactDate(seconds: number) {
  const d = new Date(seconds * 1000);
  const offset = -d.getTimezoneOffset();
  const two = (n: number) => String(n).padStart(2, "0");
  const zone =
    (offset < 0 ? "-" : "+") +
    two(Math.floor(Math.abs(offset) / 60)) +
    ":" +
    two(Math.abs(offset) % 60);
  return formatDate(seconds, true, "Absolute") + " " + zone;
}

// 日志时间始终显示完整日期与秒，不跟随日期显示偏好。
export function formatTimestamp(at: number) {
  return formatDate(at / 1000, true, "Absolute");
}

export function formatDuration(ms: number) {
  return ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(1) + " s";
}
