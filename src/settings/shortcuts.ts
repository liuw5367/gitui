import { effect, keymap, signal } from "nsh";
import { settings } from "./store";
import type { Action } from "./actions";

export const settingsOpen = signal(false);
export function shortcutLabel(id: Action) {
  const key = settings().keys[id];
  return key ? keymap.label(key) : "";
}
export function shortcut(id: Action, run: () => void, options?: { when: "notEditing" }) {
  effect(() => {
    if (settingsOpen()) return;
    const key = settings().keys[id];
    if (key) return keymap.bind(key, run, options);
  });
}
