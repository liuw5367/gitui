import { cleanup, effect, signal, Scroll, Text, untracked, View } from "nsh";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";
import { containingBranches } from "../git/refs";
import { chinese } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { Selectable } from "../ui/Copy";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function ContainingBranches(p: { w: Workbench }) {
  const w = p.w;
  const cache = new Map<string, string[]>();
  const list = signal<string[] | null>(null);
  const open = signal(false);
  const overflow = signal(false);
  const retry = signal(0);
  const key = "Containing branches";
  let generation = w.refs();
  effect(() => {
    const sha = w.selected()?.sha;
    const refs = w.refs();
    retry();
    if (refs !== generation) {
      generation = refs;
      cache.clear();
    }
    open.set(false);
    untracked(() => w.clearError(key));
    const hit = sha && cache.get(sha);
    list.set(hit || null);
    if (!sha || hit || !w.sidebar()) return;
    const timer = setTimeout(() => {
      void w.read(
        key,
        (git) => containingBranches(git, sha),
        (names) => {
          if (w.selected()?.sha !== sha || refs !== w.refs()) return;
          if (cache.size >= 24) cache.delete(cache.keys().next().value!);
          cache.set(sha, names);
          list.set(names);
        },
      );
    }, 75);
    cleanup(() => {
      clearTimeout(timer);
      untracked(() => w.cancel(key));
    });
  });
  const text = () =>
    list()?.join(", ") ||
    (list()
      ? chinese()
        ? "无包含此提交的分支"
        : "No containing branches"
      : w.errors()[key]
        ? chinese()
          ? "分支加载失败"
          : "Failed to load branches"
        : chinese()
          ? "正在加载分支…"
          : "Loading branches…");
  const style = () => ({ fontFamily: uiFamily(), fontSize: type.meta, color: colors().accent });
  return (
    <View class="flex-row gap-1" style={{ maxHeight: "25%" }} testID="containing-branches">
      <View class="pt-1">
        <Icon name="GitBranch" size={13} color={colors().muted} />
      </View>
      <View class="flex-1 justify-center">
        {/* 以无按钮时的实际可用宽度测量两行，避免展开按钮挤占宽度后无法恢复。 */}
        <If when={!open()}>
          <Label size="meta" text={text()} tone="accent" />
        </If>
        <If when={open()}>
          <Scroll>
            <Selectable>
              <Text style={style()}>{text()}</Text>
            </Selectable>
          </Scroll>
        </If>
      </View>
      <If when={!!list()?.length && (open() || overflow())}>
        <Button
          small
          labelSize="small"
          label={
            open()
              ? chinese()
                ? "隐藏"
                : "Hide"
              : (chinese() ? "全部" : "Show All") + " (" + list()!.length + ")"
          }
          action={() => open.set(!open())}
        />
      </If>
      <If when={!!w.errors()[key]}>
        <Button
          small
          labelSize="small"
          label={chinese() ? "重试" : "Retry"}
          action={() => retry.update((n) => n + 1)}
        />
      </If>
      <View
        class="absolute"
        style={{ opacity: 0, left: 17, right: 0, top: 0, height: 0, overflow: "hidden" }}
      >
        <Text
          style={{ ...style(), numberOfLines: 2, flexShrink: 0 }}
          onLayout={(e) => overflow.set(e.bounds.size.height > type.meta * 1.8)}
        >
          {text()}
        </Text>
      </View>
    </View>
  );
}
