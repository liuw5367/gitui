import { effect, keymap, View } from "nsh";
import { settings } from "../settings/store";
import { shortcutLabel } from "../settings/shortcuts";
import { actionChoices } from "../settings/commands";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import { Tabs, Tab } from "nsh/base";
import { t } from "../settings/i18n";
import { Hint, Label, fieldStyle } from "../ui/Controls";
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

export function SearchModes(p: { mode: Mode; change: (mode: Mode) => void }) {
  const options = Object.keys(modes) as Mode[];
  for (const mode of options) {
    effect(() => {
      const key = settings().keys[modes[mode]];
      if (mode !== p.mode && key) return keymap.bind(key, () => p.change(mode));
    });
  }
  return (
    <Tabs
      testID="search-modes"
      accessibilityLabel="Search mode"
      class="flex-row gap-1"
      style={{ flexShrink: 0 }}
    >
      <Each of={options}>
        {(item) => (
          <Tab
            selected={p.mode === item()}
            accessibilityLabel={item()}
            onPress={() => {
              if (p.mode !== item()) p.change(item());
            }}
          >
            <View
              class="px-3 rounded-md justify-center hover:bg-black/5 dark:hover:bg-white/10"
              tooltip={<Hint label={item()} shortcut={shortcutLabel(modes[item()])} />}
              style={{
                height: 30,
                backgroundColor: p.mode === item() ? colors().selected : undefined,
                borderWidth: 1,
                borderColor: p.mode === item() ? colors().accent : "transparent",
              }}
            >
              <Label
                text={t(item())}
                bold={p.mode === item()}
                tone={p.mode === item() ? "accent" : "muted"}
              />
            </View>
          </Tab>
        )}
      </Each>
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
