import { signal, type Signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { chinese } from "../settings/i18n";
import { colors } from "../design/theme";
import { Check } from "../ui/Check";
import { Button } from "../ui/Controls";
import { splitPreference } from "../ui/split";
import { paletteSurface, SearchModes, type Mode } from "./SearchModes";
import type { Workbench } from "./workbench";

const searchKey = "Search in Repository";
const top = 54;
const edge = 16;
const minWidth = 520;
const minHeight = 240;

// 三个搜索模式共用同一个弹层与标签栏：切换时只替换内容区，保留标签选中态动画。
export function SearchPalette(p: {
  mode: Mode;
  w: Workbench;
  compact: Signal<boolean>;
  change: (mode: Mode, query: string) => void;
  children?: JSX.Element;
}) {
  const options = p.w.searchOptions;
  const busy = () => p.w.busy().includes(searchKey);
  const viewport = signal({ width: 0, height: 0 });
  const widthPref = splitPreference("palette.width", 0.68, 0.4, 1);
  const heightPref = splitPreference("palette.height", 0.6, 0.3, 1);
  const left = () => Math.round(viewport().width * 0.16);
  const maxWidth = () => Math.max(minWidth, viewport().width - left() - edge);
  const maxHeight = () => Math.max(minHeight, viewport().height - top - edge);
  const width = () =>
    viewport().width
      ? Math.min(maxWidth(), Math.max(minWidth, Math.round(viewport().width * widthPref.value())))
      : undefined;
  const height = () =>
    viewport().height
      ? Math.min(
          maxHeight(),
          Math.max(minHeight, Math.round(viewport().height * heightPref.value())),
        )
      : undefined;
  let startX = 0,
    startY = 0,
    startWidth = 0,
    startHeight = 0;
  const close = () => {
    if (p.mode === "Commands") p.w.actionChoices.set(null);
    else if (p.mode === "Files") p.w.closeQuickFile();
    else p.w.searchOpen.set(false);
    p.w.restoreFocus();
  };
  return (
    <>
      <View
        testID="palette-backdrop"
        class="absolute inset-0"
        style={{ backgroundColor: "transparent" }}
        onLayout={(e) => viewport.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
        onPress={close}
      />
      <View
        class="absolute gap-2 p-3"
        onLayout={(e) => p.compact.set(e.bounds.size.width < 680)}
        style={{
          ...paletteSurface(),
          left: "16%",
          top,
          width: width() ?? "68%",
          height: height() ?? "60%",
        }}
      >
        <View class="flex-row items-center gap-2">
          <SearchModes mode={p.mode} change={(mode) => p.change(mode, p.w.paletteQuery)} />
          <View class="flex-1" />
          <If when={p.mode === "Text"}>
            <View class="flex-row items-center gap-2">
              <Check
                small
                name="Match case"
                hint="Match case"
                label={p.compact() ? "Aa" : "Match case"}
                checked={options().matchCase}
                action={() => options.update((o) => ({ ...o, matchCase: !o.matchCase }))}
              />
              <Check
                small
                name="Whole word"
                hint="Whole word"
                label={p.compact() ? (chinese() ? "全词" : "Word") : "Whole word"}
                checked={options().word}
                action={() => options.update((o) => ({ ...o, word: !o.word }))}
              />
              <Check
                small
                name="Include untracked"
                hint="Include untracked"
                label={p.compact() ? "Untracked" : "Include untracked"}
                checked={options().untracked}
                action={() => options.update((o) => ({ ...o, untracked: !o.untracked }))}
              />
              <If when={busy()}>
                <Button label="Cancel" action={() => p.w.cancel(searchKey)} />
              </If>
            </View>
          </If>
        </View>
        {p.children}
        <View
          testID="palette-resize"
          accessibilityLabel="Resize search panel"
          class="absolute items-end justify-end hover:bg-black/5 dark:hover:bg-white/10"
          style={{ right: 0, bottom: 0, width: 20, height: 20, cursor: "nwse-resize" }}
          onTouchStart={(e) => {
            widthPref.begin();
            heightPref.begin();
            startX = e.pageX;
            startY = e.pageY;
            startWidth = width() ?? viewport().width * 0.68;
            startHeight = height() ?? viewport().height * 0.6;
          }}
          onTouchMove={(e) => {
            const nextWidth = Math.min(
              maxWidth(),
              Math.max(minWidth, Math.round(startWidth + e.pageX - startX)),
            );
            const nextHeight = Math.min(
              maxHeight(),
              Math.max(minHeight, Math.round(startHeight + e.pageY - startY)),
            );
            widthPref.move(nextWidth / viewport().width);
            heightPref.move(nextHeight / viewport().height);
          }}
          onTouchEnd={() => {
            widthPref.save();
            heightPref.save();
          }}
        >
          <View
            style={{
              width: 8,
              height: 8,
              marginRight: 3,
              marginBottom: 3,
              borderRightWidth: 2,
              borderBottomWidth: 2,
              borderColor: colors().muted,
            }}
          />
        </View>
      </View>
    </>
  );
}
