import { Clipboard, effect, keymap, signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button } from "./Controls";

export async function copyText(text: string) {
  return (await Clipboard.writeText(text)) !== "failed";
}

// 只在存在内容选区时注册复制。输入框和原生 DiffView 继续处理自己的快捷键。
export function Selectable(p: { children?: JSX.Element }) {
  const selection = signal("");
  effect(() => {
    if (selection()) {
      return keymap.bind("mod+c", () => { void copyText(selection()); }, { when: "notEditing" });
    }
  });
  return <View selectable onSelectionChange={event => selection.set(event.text)} class="gap-2">
    {p.children}
  </View>;
}

export function CopyButton(p: { label: string; text: string }) {
  return <Button label={p.label} icon="Copy" compact action={() => { void copyText(p.text); }} />;
}
