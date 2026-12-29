import { cleanup, effect, signal, Scroll, untracked, View } from "nsh";
import { ExpandableText } from "./ExpandableText";
import { containingBranches } from "../git/refs";
import { chinese } from "../settings/i18n";
import { Button, Hint } from "../ui/Controls";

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
  return (
    <If when={!onlyCurrent()}>
      <View
        class="flex-row gap-1"
        style={{ minHeight: 18, maxHeight: "25%" }}
        testID="containing-branches"
        tooltip={!open() && overflow() ? <Hint literal label={text()} /> : undefined}
      >
        <Scroll class="flex-1">
          <ExpandableText
            text={text()}
            lines={1}
            expanded={open()}
            count={list()?.length ?? 0}
            overflow={overflow.set}
            showLink={!!list()?.length && overflow()}
            toggle={() => open.set(!open())}
          />
        </Scroll>
        <If when={!!w.errors()[key]}>
          <Button
            small
            labelSize="small"
            label={chinese() ? "重试" : "Retry"}
            action={() => retry.update((n) => n + 1)}
          />
        </If>
      </View>
    </If>
  );
}
