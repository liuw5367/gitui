import { effect, keymap, token } from "nsh";
import { settings } from "../settings/store";
import { shortcutLabel } from "../settings/shortcuts";
import { actionChoices } from "../settings/commands";
import type { JSX } from "nsh/types";
import { Tabs, TabsList, TabsTrigger } from "nsh-ui";
import { t } from "../settings/i18n";
import { FilterField, Hint, searchStyle } from "../ui/Controls";
import { surface } from "../ui/Dialog";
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

// 三个搜索模式共用弹层尺寸，切换标签或结果数量变化时不改变窗口高度。
export function paletteSurface() {
  return {
    ...surface("popover"),
    left: "16%",
    right: "16%",
    top: 54,
    height: "60%",
    maxHeight: "84%",
    boxShadow: [{ x: 0, y: 4, blur: 18, color: "oklch(0 0 0 / 16%)" }],
  } as const;
}

export function PaletteField(p: { children?: JSX.Element }) {
  return (
    <FilterField height={token("control-height")} iconSize={16} radius={token("input-radius")}>
      {p.children}
    </FilterField>
  );
}
export function paletteField() {
  return { ...searchStyle(), height: token("control-height") - 2, flex: 1 };
}
