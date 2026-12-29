import { FeedbackContext } from "./Feedback";
import { Clipboard, effect, keymap, signal, Text, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button, Hint, Label } from "./Controls";
import { t } from "../settings/i18n";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";

export function useCopy() {
  const notify = FeedbackContext();
  return async (text: string, warning?: string) => {
    try {
      const result = await Clipboard.writeText(text);
      if (result === "written")
        return warning ? notify(warning, "warning") : notify("Copied to clipboard");
      if (result === "requested") return notify("Copy requested", "warning");
    } catch {
      // 权限被拒绝时与写入失败使用相同的用户提示。
    }
    notify("Could not copy", "error");
  };
}

// 只在存在内容选区时注册复制。输入框和原生 DiffView 继续处理自己的快捷键。
export function Selectable(p: { children?: JSX.Element; compact?: boolean }) {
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
    <View
      selectable
      onSelectionChange={(event) => selection.set(event.text)}
      class={p.compact ? "gap-0" : "gap-2"}
    >
      {p.children}
    </View>
  );
}

export function CopyButton(p: { label: string; text: string; tiny?: boolean }) {
  const copyText = useCopy();
  return (
    <Button
      label={p.label}
      icon="Copy"
      compact
      tiny={p.tiny}
      action={() => {
        void copyText(p.text);
      }}
    />
  );
}

export function CopyPath(p: {
  path: string;
  oldPath?: string;
  bold?: boolean;
  textWidth?: boolean;
  basename?: boolean;
}) {
  const copyText = useCopy();
  const text = () =>
    p.basename ? p.path.split("/").pop()! : p.oldPath ? p.oldPath + " → " + p.path : p.path;
  const label = () => t("Copy path") + ": " + p.path;
  if (p.textWidth)
    return (
      <Text
        role="button"
        accessibilityLabel={label()}
        tooltip={<Hint label={label()} />}
        onPress={() => void copyText(p.path)}
        style={{
          alignSelf: "center",
          flexShrink: 1,
          color: colors().ink,
          fontSize: type.body,
          fontFamily: uiFamily(),
          fontWeight: p.bold ? 600 : 400,
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {text()}
      </Text>
    );
  return (
    <View
      role="button"
      accessibilityLabel={label()}
      tooltip={<Hint label={label()} />}
      class="flex-row items-center flex-1 min-w-0 rounded-md hover:bg-black/5 dark:hover:bg-white/10 active:opacity-60"
      onPress={() => void copyText(p.path)}
    >
      <Label text={text()} bold={p.bold} />
    </View>
  );
}
