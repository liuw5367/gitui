import { effect, keymap, View } from "nsh";
import { settings } from "../settings/store";
import { shortcutLabel } from "../settings/shortcuts";
import { actionChoices } from "../settings/commands";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import { Segments, fieldStyle } from "../ui/Controls";
import type { Workbench } from "./workbench";

const modes = {
  Commands: "findAction",
  "File names": "quickFile",
  "Full text": "repositorySearch",
} as const;
type Mode = keyof typeof modes;

// 切换模式不覆盖进入面板前的焦点。收起旧视图后再获取当前可执行命令。
export function openSearchMode(w: Workbench, mode: Mode) {
  if (w.quickFile()) w.closeQuickFile();
  w.searchOpen.set(false);
  w.actionChoices.set(null);
  if (mode === "Commands") {
    w.actionChoices.set(
      actionChoices(() => {
        w.actionChoices.set(null);
        w.restoreFocus();
      }),
    );
  } else if (mode === "File names") {
    w.quickFile.set(true);
    if (w.tab() !== "Files") w.loadWorkingFiles();
  } else w.searchOpen.set(true);
}

export function SearchModes(p: { mode: Mode; change: (mode: Mode) => void }) {
  const options = Object.keys(modes) as Mode[];
  for (const mode of options) {
    effect(() => {
      const key = settings().keys[modes[mode]];
      if (mode !== p.mode && key) return keymap.bind(key, () => p.change(mode));
    });
  }
  return (
    <View style={{ flexShrink: 0 }}>
      <Segments
        label="Search mode"
        options={options}
        value={p.mode}
        shortcuts={Object.fromEntries(options.map((mode) => [mode, shortcutLabel(modes[mode])]))}
        change={(value) => p.change(value as Mode)}
      />
    </View>
  );
}
export type ChangeMode = (mode: Mode) => void;

export function PaletteField(p: { children?: JSX.Element }) {
  return (
    <View
      class="flex-row items-center px-2 rounded-lg"
      style={{
        flexGrow: 1,
        flexShrink: 1,
        height: 36,
        maxHeight: 36,
        backgroundColor: colors().canvas,
        borderWidth: 1,
        borderColor: colors().line,
      }}
    >
      <Icon name="Search" size={16} color={colors().muted} />
      {p.children}
    </View>
  );
}
export function paletteField() {
  return { ...fieldStyle("canvas"), height: 32, flex: 1 };
}
