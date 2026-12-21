import { command } from "./commands";
import { effect, keymap, signal, type KeyBindingOptions } from "nsh";
import { settings } from "./store";
import type { Action } from "./actions";

export const settingsOpen = signal(false);
export function shortcutLabel(id: Action) {
  const key = settings().keys[id];
  return key ? keymap.label(key) : "";
}
export function shortcut(
  id: Action,
  run: () => void,
  options?: KeyBindingOptions,
  enabled?: () => boolean,
) {
  if (!options?.overFocused) command(id, run, enabled, options?.when ?? "auto");
  effect(() => {
    if (settingsOpen() || (enabled && !enabled())) return;
    const key = settings().keys[id];
    if (key) return keymap.bind(key, run, options);
  });
}
