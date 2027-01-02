import { effect, keymap, View } from "nsh";
import { settings } from "../settings/store";
import { shortcutLabel } from "../settings/shortcuts";
import { actionChoices } from "../settings/commands";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import { Tabs, TabsList, TabsTrigger } from "nsh-ui";
import { t } from "../settings/i18n";
import { Hint, fieldStyle } from "../ui/Controls";
import type { Workbench } from "./workbench";

const modes = {
  Commands: "findAction",
  Files: "quickFile",
  Text: "repositorySearch",
} as const;
type Mode = keyof typeof modes;

// 切换模式不覆盖进入面板前的焦点。收起旧视图后再获取当前可执行命令。
export function openSearchMode(w: Workbench, mode: Mode, query = "") {
  w.paletteQuery = query;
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
  } else if (mode === "Files") {
    w.quickFile.set(true);
    if (w.tab() !== "Files") w.loadWorkingFiles();
  } else w.searchOpen.set(true);
}

export function SearchModes(p: { mode: Mode; change: (mode: Mode) => void; shortcuts?: boolean }) {
  const options = Object.keys(modes) as Mode[];
  for (const mode of options) {
    effect(() => {
      if (p.shortcuts === false) return;
      const key = settings().keys[modes[mode]];
      if (mode !== p.mode && key) return keymap.bind(key, () => p.change(mode));
    });
  }
  return (
    <Tabs
      testID="search-modes"
      value={p.mode}
      style={{ flexShrink: 0 }}
      onChange={({ value }) => {
        const mode = options.find((option) => option === value);
        if (mode && mode !== p.mode) p.change(mode);
      }}
    >
      <TabsList variant="outline" size="sm" accessibilityLabel="Search mode">
        <Each of={options}>
          {(item) => (
            <TabsTrigger
              value={item()}
              accessibilityLabel={item()}
              tooltip={<Hint label={item()} shortcut={shortcutLabel(modes[item()])} />}
            >
              {t(item())}
            </TabsTrigger>
          )}
        </Each>
      </TabsList>
    </Tabs>
  );
}
export type ChangeMode = (mode: Mode, query: string) => void;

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
