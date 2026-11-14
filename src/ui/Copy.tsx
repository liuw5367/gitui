import { FeedbackContext } from "./Feedback";
import { Clipboard, effect, keymap, signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button } from "./Controls";

export function useCopy() {
  const notify = FeedbackContext();
  return async (text: string) => {
    try {
      const result = await Clipboard.writeText(text);
      if (result === "written") return notify("Copied to clipboard");
      if (result === "requested") return notify("Copy requested");
    } catch {
      // 权限被拒绝时与写入失败使用相同的用户提示。
    }
    notify("Could not copy", true);
  };
}

// 只在存在内容选区时注册复制。输入框和原生 DiffView 继续处理自己的快捷键。
export function Selectable(p: { children?: JSX.Element }) {
  const copyText = useCopy();
  const selection = signal("");
  effect(() => {
    if (selection()) {
      return keymap.bind(
        "mod+c",
        () => {
          void copyText(selection());
        },
        { when: "notEditing" },
      );
    }
  });
  return (
    <View selectable onSelectionChange={(event) => selection.set(event.text)} class="gap-2">
      {p.children}
    </View>
  );
}

export function CopyButton(p: { label: string; text: string }) {
  const copyText = useCopy();
  return (
    <Button
      label={p.label}
      icon="Copy"
      compact
      action={() => {
        void copyText(p.text);
      }}
    />
  );
}
