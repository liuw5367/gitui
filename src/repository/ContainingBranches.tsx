import { cleanup, effect, signal, Scroll, Text, untracked, View } from "nsh";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";
import { containingBranches } from "../git/refs";
import { chinese } from "../settings/i18n";
import { Button, Hint, Label } from "../ui/Controls";
import { Selectable } from "../ui/Copy";

import type { Workbench } from "./workbench";

export function ContainingBranches(p: {
  w: Workbench;
  membership: (value: boolean | null) => void;
}) {
  const w = p.w;
  const cache = new Map<string, string[]>();
  const list = signal<string[] | null>(null);
  const open = signal(false);
  const overflow = signal(false);
  const width = signal(0);
  const endX = signal(0);
  const endY = signal(0);
  const linkWidth = signal(0);
  const hide = () => (chinese() ? "隐藏" : "Hide");
  const all = () => (chinese() ? "全部" : "Show All") + " (" + (list()?.length ?? 0) + ")";
  const inline = () => linkWidth() > 0 && endX() + linkWidth() <= width();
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
  // 用完整引用判断，避免同名的本地分支与远程跟踪分支混淆。
  const current = () => w.current()?.full;
  const onlyCurrent = () => list()?.length === 1 && list()?.[0] === current();
  effect(() => {
    const ref = current(),
      all = list();
    p.membership(ref && all ? all.includes(ref) : null);
  });
  const text = () =>
    list()
      ?.map((full) => full.split("/").slice(2).join("/"))
      .join(", ") ||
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
    <If when={!onlyCurrent()}>
      <View
        class="flex-row gap-1"
        style={{ minHeight: 18, maxHeight: "25%" }}
        testID="containing-branches"
        tooltip={!open() && overflow() ? <Hint literal label={text()} /> : undefined}
      >
        <If when={!open()}>
          <Label grow size="meta" text={text()} tone="accent" />
          <If when={!!list()?.length && overflow()}>
            <View
              role="button"
              accessibilityLabel={all()}
              class="justify-center active:opacity-60"
              onPress={() => open.set(true)}
            >
              <Label size="small" bold text={all()} />
            </View>
          </If>
        </If>
        <If when={open()}>
          <Scroll class="flex-1">
            <View onLayout={(e) => width.set(e.bounds.size.width)}>
              <Selectable>
                <Text
                  style={style()}
                  onTextLayout={(e) => {
                    // 用原生排版后的末行宽度放置收起链接。宽度不足时让链接独占下一行。
                    const line = e.lines[e.lines.length - 1]?.bounds;
                    endX.set(line ? line.origin.x + line.size.width + 6 : 0);
                    endY.set(line?.origin.y ?? 0);
                  }}
                >
                  {text()}
                </Text>
              </Selectable>
              <View
                role="button"
                accessibilityLabel={hide()}
                class="self-start active:opacity-60"
                style={inline() ? { position: "absolute", left: endX(), top: endY() } : {}}
                onLayout={(e) => linkWidth.set(e.bounds.size.width)}
                onPress={() => open.set(false)}
              >
                <Label size="meta" bold text={hide()} />
              </View>
            </View>
          </Scroll>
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
          style={{ opacity: 0, left: 0, right: 0, top: 0, height: 0, overflow: "hidden" }}
        >
          <Text
            style={{ ...style(), numberOfLines: 2, flexShrink: 0 }}
            onTextLayout={(e) => overflow.set(e.lines.length > 1)}
          >
            {text()}
          </Text>
        </View>
      </View>
    </If>
  );
}
