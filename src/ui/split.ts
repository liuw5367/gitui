import { cleanup, signal } from "nsh";
import * as Storage from "../settings/storage";

// 拖动时只更新当前窗口，松开后才保存。迟到的读取不能覆盖已经开始的拖动。
export function splitPreference(key: string, initial: number, min: number, max: number) {
  const value = signal(initial);
  let changed = false,
    alive = true;
  cleanup(() => {
    alive = false;
  });
  void Storage.getItem(key)
    .then((raw) => {
      const n = Number(raw);
      if (alive && !changed && n >= min && n <= max) value.set(n);
    })
    .catch(() => {});
  return {
    value,
    begin() {
      changed = true;
    },
    move(n: number) {
      if (Number.isFinite(n)) value.set(Math.max(min, Math.min(max, n)));
    },
    save() {
      if (changed) void Storage.setItem(key, String(value())).catch(() => {});
    },
  };
}
