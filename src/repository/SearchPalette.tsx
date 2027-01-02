import { type Signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { chinese } from "../settings/i18n";
import { Check } from "../ui/Check";
import { Button } from "../ui/Controls";
import { paletteSurface, SearchModes, type Mode } from "./SearchModes";
import type { Workbench } from "./workbench";

const searchKey = "Search in Repository";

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
        onPress={close}
      />
      <View
        class="absolute gap-2 p-3"
        onLayout={(e) => p.compact.set(e.bounds.size.width < 680)}
        style={paletteSurface()}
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
      </View>
    </>
  );
}
