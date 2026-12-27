import { primaryModifier } from "../platform";
import { Menu, type MenuItem } from "nsh/desktop";
import type { ContextMenuEvent } from "nsh/types";
import { useCopy } from "../ui/Copy";
import { shortSha, type Commit } from "../git/parse";
import { Spinner } from "../ui/Spinner";
import { stashRowKey } from "../git/stash";
import { stashMenu } from "./StashManager";
import { splitPreference } from "../ui/split";
import { t } from "../settings/i18n";
import { settings } from "../settings/store";
import { formatDate } from "../settings/format";
import { context, refMenu } from "./BranchMenu";
import { graph, linearRuns, graphWidth as laneWidth } from "../git/graph";
import { groupBadges, RefBadges } from "../ui/RefBadges";
import { Graph } from "../ui/Graph";
import { HistorySha } from "../ui/Sha";
import { cleanup, computed, effect, untracked, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { shortcutLabel } from "../settings/shortcuts";
import type { InputRef, ListRef } from "nsh/types";
import { colors, glyph, layout, type } from "../design/theme";
import { searchStyle, Hint, ListStatus, Label, Button } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Timeline(p: { w: Workbench }) {
  const copy = useCopy();
  function popup(items: MenuItem[], e: ContextMenuEvent) {
    const owner = p.w;
    void Menu.popup(items, e.pagePosition).catch((error) =>
      owner.errors.update((old) => ({ ...old, Menu: String(error) })),
    );
  }
  function refActions(full: string, remote: string | undefined, e: ContextMenuEvent) {
    const owner = p.w;
    const refs = remote ? [full, remote] : [full];
    const targets = refs.flatMap((name) => owner.refs().filter((r) => r.full === name));
    if (!targets.length) return;
    popup(
      targets.length === 1
        ? refMenu(owner, targets[0], copy)
        : targets.map((ref) => ({
            label: ref.name,
            submenu: refMenu(owner, ref, copy),
          })),
      e,
    );
  }
  function rowMenu(row: Commit, e: ContextMenuEvent) {
    const stash = stashes().get(row.sha);
    if (stash) return stashMenu(p.w, stash, e);
    if (currentRow(row.sha))
      context(p.w, { kind: "Commit", name: row.title, sha: row.sha, current: false }, e, copy);
  }
  function openFilter(tab: string) {
    p.w.filterTab.set(tab);
    p.w.filtering.set(true);
  }
  // 原生 List 预建多屏单元格，离开可见区的行只保留标题和交互。
  const windowRows = signal({ first: 0, last: 24 });
  const listHeight = signal(0);
  const rowsHeight = () => displayRows().length * layout.historyRow;
  const wide = signal(true);
  const showAuthor = signal(true);
  const showDate = signal(true);
  const narrow = signal(false);
  const author = splitPreference("history.author", 105, 80, 200);
  const date = splitPreference("history.date.extra", 0, 0, 75);
  let origin = 0;
  function grip(pref: typeof author) {
    return (
      <View
        accessibilityLabel={pref === author ? "Resize author" : "Resize date"}
        class="absolute items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
        style={{ cursor: "col-resize", left: -11, top: 0, bottom: 0, width: 10 }}
        onTouchStart={(e) => {
          pref.begin();
          origin = e.pageX + pref.value();
        }}
        onTouchMove={(e) => pref.move(Math.round(origin - e.pageX))}
        onTouchEnd={() => pref.save()}
      >
        <View style={{ width: 1, height: 14, backgroundColor: colors().line }} />
      </View>
    );
  }
  const dateWidth = () =>
    !showDate()
      ? 0
      : narrow()
        ? Math.ceil((76 * type.meta) / 12)
        : (wide() ? date.value() : 0) +
          Math.ceil(((settings().date === "Absolute" ? 145 : 85) * type.meta) / 12);
  const shaWidth = () => Math.ceil((58 * type.small) / 11);
  let ref: ListRef | undefined;
  let delay: number | undefined;
  let input: InputRef | undefined;
  const restoreSearch = () => input?.focus();
  cleanup(() => {
    input = undefined;
  });
  effect(() => {
    if (p.w.focusSearch()) {
      input?.focus();
      input?.selectAll();
    }
  });
  // 进入文件历史后搜索框卸载，旧的延迟查询不能覆盖新历史。
  effect(() => {
    if (p.w.fileScope()) {
      clearTimeout(delay);
      input = undefined;
    }
  });
  cleanup(() => {
    ref = undefined;
  });
  effect(() => {
    // 会话改变时取消上一仓库的搜索延时。
    void p.w;
    return () => clearTimeout(delay);
  });
  const pair = computed(() =>
    p.w.range()?.from && p.w.range()?.to ? p.w.range() : p.w.exclusive(),
  );
  const totals = signal<{ from: number; to: number } | null>(null);
  effect(() => {
    const w = p.w,
      range = pair();
    totals.set(null);
    if (!range?.from || !range.to) return;
    const spec = range.from.sha + "..." + range.to.sha;
    untracked(
      () =>
        void w.read(
          "Comparison counts",
          (git) => git.run(["rev-list", "--left-right", "--count", spec, "--"]),
          (data) => {
            const [from, to] = data.trim().split("\t").map(Number);
            totals.set({ from, to });
          },
        ),
    );
    return () => untracked(() => w.cancel("Comparison counts"));
  });
  function sideName(side: "from" | "to") {
    const end = pair()?.[side];
    if (!end) return "";
    const label = end.label;
    const width = narrow() ? 9 : 21;
    return t("Only in") + " " + (label.length > width ? "…" + label.slice(-width) : label);
  }
  const showGraph = () =>
    !p.w.fileScope() &&
    !p.w.search() &&
    !p.w.authors().length &&
    !Object.entries(p.w.options()).some(([key, value]) => key !== "firstParent" && !!value);
  const picked = computed(() => new Set(p.w.picked().map((item) => item.sha)));
  const stashRows = computed(() =>
    !p.w.start() && !p.w.exclusive() && !p.w.filtered() && showGraph()
      ? p.w.stashes().map((stash) => ({
          sha: stashRowKey(stash),
          parents: stash.parent ? [stash.parent] : [],
          title: stash.title,
          author: "",
          email: "",
          committer: "",
          authored: stash.time ?? 0,
          time: stash.time ?? 0,
          stash,
        }))
      : [],
  );
  const historyRows = computed(() =>
    stashRows().length ? [...stashRows(), ...p.w.history()] : p.w.history(),
  );
  const stashes = computed(() => new Map(stashRows().map((row) => [row.sha, row.stash])));
  const lanes = computed(() =>
    graph(
      showGraph() ? historyRows() : [],
      9,
      p.w.graphSeed(),
      undefined,
      p.w.options().firstParent,
    ),
  );
  const parents = computed(() => new Set(p.w.selected()?.parents ?? []));
  const children = computed(() => {
    const result = new Map<string, string[]>();
    for (const c of p.w.history())
      for (const id of c.parents) {
        const list = result.get(id) ?? [];
        list.push(c.sha);
        result.set(id, list);
      }
    return result;
  });
  const hover = signal("");
  const focus = computed(() => {
    const over = hover();
    const sha = (over && lanes().has(over) ? over : p.w.selected()?.sha) ?? "";
    const lane = lanes().get(sha);
    if (!lane) return;
    const index = stashes().has(sha)
      ? stashRows().findIndex((s) => s.sha === sha)
      : p.w.historyIndex(sha) + stashRows().length;
    return { sha, index, parents: new Set(lane.outgoingIds), hover: sha === over };
  });
  function describe(id: string) {
    const title = p.w.history()[p.w.historyIndex(id)]?.title;
    return shortSha(id) + (title ? " · " + title : "");
  }
  function navigate(parent: boolean, direct: boolean) {
    const w = p.w,
      c = w.selected();
    if (!c || w.selectedStash() || w.fileScope()) return;
    if (direct) {
      const id = c.parents[parent ? 0 : 1];
      if (id) w.followCommit(id);
      return;
    }
    const ids = parent ? c.parents : (children().get(c.sha) ?? []);
    const go = (id: string) => {
      w.actionChoices.set(null);
      if (w.historyIndex(c.sha) >= 0) w.followCommit(id);
    };
    if (ids.length === 1) go(ids[0]);
    else if (ids.length)
      w.actionChoices.set(
        ids.map((id, i) => ({
          id,
          title: describe(id),
          detail: t(parent ? "Parent" : "Children") + " " + (i + 1),
          keywords: id,
          run: () => go(id),
        })),
      );
  }
  const graphWidth = computed(() => laneWidth(lanes(), wide() ? 9 : narrow() ? 4 : 6));
  const badges = computed(() => groupBadges(p.w.refs()));
  const folded = signal<string[][]>([]);
  effect(() => {
    void p.w;
    folded.set([]);
    hover.set("");
  });
  function canFold(run: string[]) {
    return run.every(
      (sha) => !picked().has(sha) && p.w.selected()?.sha !== sha && p.w.target()?.sha !== sha,
    );
  }
  const foldable = computed(() => {
    if (!showGraph() || p.w.filtered() || p.w.exclusive() || p.w.range()) return [];
    const keep = new Set(badges().keys());
    keep.add(p.w.headSha());
    return linearRuns(historyRows(), lanes(), keep);
  });
  // 只保留用户主动折叠且仍与当前拓扑一致的区段，追加页面不会自动隐藏新加载的提交。
  const shownFolds = computed(() => {
    if (!folded().length) return [];
    const starts = new Map(foldable().map((run) => [run[0], run]));
    return folded().filter((run) => {
      const current = starts.get(run[0]);
      return (
        current?.length === run.length && run.every((sha, i) => sha === current[i]) && canFold(run)
      );
    });
  });
  effect(() => {
    const valid = shownFolds();
    if (valid.length !== folded().length) folded.set(valid);
  });
  const summaries = computed(() => new Map(shownFolds().map((run) => [run[0], run])));
  const displayRows = computed(() => {
    if (!shownFolds().length) return historyRows();
    const hidden = new Set(shownFolds().flatMap((run) => run.slice(1)));
    return historyRows().filter((c) => !hidden.has(c.sha));
  });
  function changeFolds(runs: string[][]) {
    const top = p.w.historyTop;
    hover.set("");
    folded.set(runs);
    if (top) p.w.scrollAnchor.set({ sha: runs.find((run) => run.includes(top))?.[0] ?? top });
  }
  function toggleFolds() {
    changeFolds(shownFolds().length ? [] : foldable().filter(canFold));
  }
  function expand(first: string) {
    changeFolds(shownFolds().filter((run) => run[0] !== first));
  }
  function rawIndex(sha: string) {
    return stashes().has(sha)
      ? stashRows().findIndex((s) => s.sha === sha)
      : p.w.historyIndex(sha) + stashRows().length;
  }
  // 刷新时按可见行定位，保持分支目标、提交多选及当前比较不变。
  effect(() => {
    const anchor = p.w.scrollAnchor();
    if (!anchor) return;
    const index = displayRows().findIndex((row) => row.sha === anchor.sha);
    p.w.scrollAnchor.set(null);
    if (index >= 0) ref?.scrollToIndex({ index, viewPosition: 0, animated: false });
  });
  // 新查询回到首行，防止旧滚动位置在新列表底部立即触发翻页。
  let initialTop = p.w.historyTop;
  effect(() => {
    void p.w.historyReset();
    // 从编辑器返回时列表可能已重新挂载。只在首次挂载恢复，显式定位优先。
    const top = initialTop;
    initialTop = "";
    const index = top ? untracked(() => displayRows().findIndex((row) => row.sha === top)) : -1;
    if (index > 0 && !untracked(() => p.w.target())) {
      const timer = setTimeout(
        () => ref?.scrollToIndex({ index, viewPosition: 0, animated: false }),
        0,
      );
      return () => clearTimeout(timer);
    }
    ref?.scrollToOffset({ offset: 0, animated: false });
  });
  let scrolled: ReturnType<typeof p.w.target> = null;
  effect(() => {
    const target = p.w.target();
    if (!target || scrolled === target || p.w.busy().includes("History")) return;
    let index = displayRows().findIndex((c) => c.sha === (target.top || target.sha));
    if (index < 0 && target.top) index = displayRows().findIndex((c) => c.sha === target.sha);
    if (index >= 0) {
      const timer = setTimeout(() => {
        ref?.scrollToIndex({ index, viewPosition: target.top ? 0 : 0.35, animated: false });
        scrolled = target;
      }, 40);
      return () => clearTimeout(timer);
    }
  });
  function move(delta: number, shift: boolean) {
    const current = p.w.historyIndex(p.w.selected()?.sha);
    const last = p.w.history().length - 1;
    const i = current < 0 ? (delta > 1 ? last : 0) : Math.max(0, Math.min(last, current + delta));
    if (i === current) return;
    if (p.w.history()[i]) {
      const row = p.w.history()[i];
      const compressed = shownFolds().length > 0;
      p.w.select(row, { platform: false, shift });
      if (compressed) p.w.target.set({ sha: row.sha });
      else
        ref?.scrollToIndex({ index: i + stashRows().length, viewPosition: 0.5, animated: false });
    }
  }
  const versionIndex = () => p.w.historyIndex(p.w.selected()?.sha);
  const versionPath = () =>
    p.w.history()[versionIndex()]?.historicalPath ?? p.w.fileScope()?.path ?? "";
  // 原生列表可能刚切换数据源，丢弃仍指向旧行的点击和右键事件。
  const currentRow = (sha: string) => p.w.historyIndex(sha) >= 0;
  return (
    <View
      class="flex-1"
      onLayout={(e) => {
        // 收窄时依次让出 SHA、作者、时间的位置，优先保证提交说明可读。
        const width = e.bounds.size.width;
        wide.set(width > 670);
        showAuthor.set(width >= 560);
        showDate.set(width >= 375);
        narrow.set(e.bounds.size.width < 530);
      }}
    >
      <If when={pair()}>
        {(range) => (
          <View class="flex-row items-center px-3 gap-1 h-8">
            <Each of={["to", "from"] as const}>
              {(side) => (
                <View class="flex-row items-center">
                  <Button
                    tiny
                    selected={p.w.exclusive()?.side === side()}
                    label={sideName(side())}
                    action={() => p.w.onlyIn(range(), side())}
                  />
                  <If when={totals() && !narrow()}>
                    <Label size="meta" text={String(totals()?.[side()])} />
                  </If>
                </View>
              )}
            </Each>
            <Button
              testID="comparison-files"
              tiny
              label="Files"
              selected={!!p.w.range()}
              action={() => p.w.compareBranch({ from: range().from, to: range().to })}
            />
            <If when={p.w.exclusive()}>
              <Button
                compact
                tiny
                icon="X"
                label="Exit comparison"
                action={() => p.w.compare(null)}
              />
            </If>
          </View>
        )}
      </If>
      <View testID="history-filters" class="flex-row items-center px-3 gap-2 h-10">
        <View class="flex-row">
          <Button
            compact
            icon="ArrowLeft"
            label="History back"
            shortcut={shortcutLabel("historyBack")}
            disabled={!p.w.trail.back() || p.w.busy().includes("History")}
            action={() => {
              clearTimeout(delay);
              p.w.travel(false);
            }}
          />
          <Button
            compact
            icon="ArrowRight"
            label="History forward"
            shortcut={shortcutLabel("historyForward")}
            disabled={!p.w.trail.forward() || p.w.busy().includes("History")}
            action={() => {
              clearTimeout(delay);
              p.w.travel(true);
            }}
          />
          <Button
            compact
            icon="GitCommitHorizontal"
            label="Go to HEAD"
            disabled={!p.w.headSha()}
            action={() => p.w.jump(p.w.headSha())}
          />
        </View>
        <If
          when={p.w.fileScope()}
          else={
            <If when={wide()}>
              <Label text={t("History")} size="title" bold />
            </If>
          }
        >
          {(scope) => (
            <>
              <View
                class="flex-1"
                testID="version-path"
                tooltip={
                  <Hint
                    label={
                      scope().path === versionPath()
                        ? versionPath()
                        : scope().path + " → " + versionPath()
                    }
                  />
                }
              >
                <Label text={versionPath()} size="meta" bold tone="accent" />
              </View>
              <Button
                label="Newer version"
                compact
                icon="ArrowUp"
                disabled={
                  p.w.busy().includes("History") ||
                  versionIndex() < 0 ||
                  p.w.start() + versionIndex() === 0
                }
                action={() => p.w.stepVersion(-1)}
              />
              <View testID="file-history-position">
                <Label
                  text={
                    (versionIndex() < 0 ? "–" : String(p.w.start() + versionIndex() + 1)) +
                    " / " +
                    String(p.w.historyTotal() ?? "…")
                  }
                  tone="muted"
                  size="meta"
                  mono
                />
              </View>
              <Button
                label="Older version"
                compact
                icon="ArrowDown"
                disabled={
                  p.w.busy().includes("History") ||
                  !p.w.history().length ||
                  (!p.w.more() && versionIndex() === p.w.history().length - 1)
                }
                action={() => p.w.stepVersion(1)}
              />
              <Button label="Exit file history" compact icon="X" action={() => p.w.follow(null)} />
            </>
          )}
        </If>
        <If when={!p.w.fileScope()}>
          <Label text={String(p.w.historyTotal() ?? "…")} tone="muted" size="meta" grow />
          <If when={p.w.busy().includes("History")}>
            <Spinner size={12} />
          </If>
          <Each of={["Branches", "Authors"]}>
            {(tab) => {
              const count = () =>
                tab() === "Branches" ? p.w.branches().length : p.w.authors().length;
              return (
                <View
                  role="button"
                  focusable
                  tooltip={
                    <Hint
                      label={
                        (tab() === "Branches" ? p.w.branches() : p.w.authors()).join(", ") ||
                        t(tab())
                      }
                    />
                  }
                  accessibilityLabel={"Filter " + tab()}
                  onPress={() => openFilter(tab())}
                  class="flex-row items-center gap-1 px-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                  style={{
                    height: layout.search,
                    backgroundColor: count() ? colors().selected : undefined,
                  }}
                >
                  <Label
                    text={t(tab()) + (count() && wide() ? " " + count() : "")}
                    size="meta"
                    tone={count() ? "accent" : "ink"}
                  />
                  <Icon name="ChevronDown" size={11} color={colors().muted} />
                </View>
              );
            }}
          </Each>
          <Button
            compact
            icon="SlidersHorizontal"
            label="Advanced filters"
            selected={Object.values(p.w.options()).some(Boolean)}
            action={() => openFilter("More")}
          />
          <If when={!!p.w.filtered() || !!p.w.search()}>
            <Button
              compact
              icon="X"
              label="Clear filters"
              action={() => {
                clearTimeout(delay);
                p.w.options.set({});
                p.w.branches.set([]);
                p.w.authors.set([]);
                p.w.search.set("");
                p.w.applyFilters();
              }}
            />
          </If>
        </If>
        <If when={!p.w.fileScope()}>
          <View
            tooltip={<Hint label="Search commits" shortcut={shortcutLabel("searchHistory")} />}
            class="flex-row items-center px-2 gap-1 rounded-md"
            style={{ backgroundColor: colors().sidebar }}
          >
            <Icon name="Search" color={colors().muted} size={glyph.small} />
            <Input
              ref={(node) => {
                input = node;
              }}
              accessibilityLabel="Search commits"
              onFocus={() => {
                p.w.focusedControl = restoreSearch;
              }}
              onBlur={() => {
                if (p.w.focusedControl === restoreSearch) p.w.focusedControl = undefined;
              }}
              onSubmit={() => {
                clearTimeout(delay);
                p.w.submitSearch();
                input?.blur();
              }}
              value={p.w.search()}
              placeholder={t(wide() ? "Message or SHA" : "Search commits")}
              onChange={(e) => {
                p.w.exactSha.set("");
                p.w.search.set(e.value);
                p.w.cancel("History");
                p.w.cancel("History count");
                p.w.historyTotal.set(null);
                p.w.more.set(false);
                clearTimeout(delay);
                const owner = p.w;
                const text = e.value;
                delay = setTimeout(() => {
                  if (p.w === owner && owner.search() === text && !owner.fileScope())
                    owner.submitSearch();
                }, 240);
              }}
              style={searchStyle(wide() ? 190 : 104)}
            />
          </View>
        </If>
      </View>
      <View class="flex-1" style={{ flexDirection: "column" }}>
        <View
          testID="history-columns"
          class="flex-row items-center h-7 px-4 gap-3"
          style={{
            backgroundColor: colors().toolbar,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: colors().line,
          }}
        >
          <Label
            text={t("Commit") + (picked().size > 1 ? " · " + picked().size : "")}
            tone="muted"
            size="meta"
            grow
          />
          <If when={foldable().some(canFold)}>
            <Button
              compact
              tiny
              icon={shownFolds().length ? "UnfoldVertical" : "FoldVertical"}
              selected={shownFolds().length > 0}
              label={shownFolds().length ? "Expand linear history" : "Collapse linear history"}
              action={toggleFolds}
            />
          </If>
          <If when={!!p.w.exactSha() && !p.w.fileScope()}>
            <Button
              small
              labelSize="small"
              label={"SHA · " + p.w.exactSha().slice(0, 8)}
              action={() => p.w.jump(p.w.exactSha())}
            />
          </If>
          <If when={showAuthor()}>
            <View class="self-stretch justify-center" style={{ width: author.value() }}>
              {grip(author)}
              <Label text={t("Author")} size="meta" tone="muted" />
            </View>
          </If>
          <If when={showDate()}>
            <View
              testID="history-date"
              class="self-stretch justify-center"
              style={{ width: dateWidth() }}
            >
              <If when={wide()}>{grip(date)}</If>
              <Label text={t("Date")} size="meta" tone="muted" />
            </View>
          </If>
          <If when={wide()}>
            <View testID="history-sha" style={{ width: shaWidth() }}>
              <Label text={t("SHA")} size="meta" tone="muted" />
            </View>
          </If>
        </View>
        <If when={!p.w.history().length && !p.w.busy().includes("History")}>
          <View class="items-center py-8">
            <ListStatus
              error={p.w.errors().History}
              empty="No commits yet"
              noMatch="No matching commits"
              filtered={
                !!(
                  p.w.search().trim() ||
                  p.w.filtered() ||
                  p.w.fileScope() ||
                  p.w.exclusive() ||
                  p.w.range()
                )
              }
            />
          </View>
        </If>
        <View class="flex-1" onLayout={(e) => listHeight.set(e.bounds.size.height)}>
          <List
            testID="history-list"
            accessibilityLabel={
              t("Loaded commits") +
              " " +
              (p.w.start() + 1) +
              "–" +
              (p.w.start() + p.w.history().length)
            }
            onLoadMoreAtStart={() => p.w.loadHistory({ direction: "newer" })}
            class="flex-1"
            maintainVisibleContentPosition={{}}
            each={displayRows()}
            onViewableItemsChange={({ viewableItems }) => {
              if (!viewableItems.length) return;
              const rows = displayRows(),
                over = hover();
              let first = viewableItems[0].index,
                last = first,
                hoverVisible = false;
              for (const { index } of viewableItems) {
                first = Math.min(first, index);
                last = Math.max(last, index);
                if (over && rows[index]?.sha === over) hoverVisible = true;
              }
              if (over && !hoverVisible) hover.set("");
              p.w.historyTop = rows[first]?.sha ?? "";
              if (first >= windowRows().first + 2 && last <= windowRows().last - 2) return;
              windowRows.set({ first: first - 6, last: last + 6 });
            }}
            estimatedItemSize={layout.historyRow}
            keyExtractor={(item) => item.sha}
            ref={(node) => {
              ref = node;
            }}
            onLoadMore={() => p.w.loadHistory({ direction: "older" })}
            loadMoreThreshold={1}
            focusable
            captureKeys={["left", "right", "shift+left", "shift+right", "up", "down"]}
            onKeyDown={(e) => {
              if (
                p.w.filtering() ||
                e.isComposing ||
                e.modifiers.platform ||
                e.modifiers.alt ||
                e.modifiers.control
              )
                return;
              if (e.key === "ArrowLeft" || e.key === "ArrowRight")
                return navigate(e.key === "ArrowLeft", e.modifiers.shift);
              const step =
                e.key === "ArrowUp"
                  ? -1
                  : e.key === "ArrowDown"
                    ? 1
                    : e.key === "Home"
                      ? -p.w.history().length
                      : e.key === "End"
                        ? p.w.history().length
                        : 0;
              if (step) move(step, e.modifiers.shift);
            }}
          >
            {(c, index) => (
              <View
                class="flex-row items-center px-4 gap-3 hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  height: layout.historyRow,
                  backgroundColor: (
                    stashes().has(c().sha)
                      ? (p.w.selectedStash()?.oid === stashes().get(c().sha)?.oid &&
                          p.w.selectedStash()?.index === stashes().get(c().sha)?.index) ||
                        p.w.target()?.sha === c().sha
                      : picked().size
                        ? picked().has(c().sha)
                        : p.w.selected()?.sha === c().sha
                  )
                    ? colors().selected
                    : parents().has(c().sha)
                      ? colors().chip
                      : undefined,
                }}
                onContextMenu={(e) => {
                  if (!summaries().has(c().sha)) rowMenu(c(), e);
                }}
                accessibilityLabel={
                  summaries().has(c().sha) ? "Expand commits " + shortSha(c().sha) : undefined
                }
                tooltip={
                  <Hint
                    literal
                    label={
                      summaries().has(c().sha)
                        ? t("Expand linear history")
                        : stashes().has(c().sha)
                          ? c().title
                          : c().title + " · " + c().author + " <" + c().email + ">"
                    }
                  />
                }
                role="button"
                focusable
                onPress={(e) => {
                  if (summaries().has(c().sha)) return expand(c().sha);
                  // 跨折叠区间的 Shift 操作先展开，避免隐式选中不可见提交。
                  if (e.modifiers.shift && shownFolds().length) return changeFolds([]);
                  const stash = stashes().get(c().sha);
                  ref?.focus();
                  if (stash) p.w.selectStash(stash, c());
                  else if (currentRow(c().sha))
                    p.w.select(c(), {
                      platform: primaryModifier(e.modifiers),
                      shift: e.modifiers.shift,
                    });
                }}
              >
                <If
                  when={!summaries().has(c().sha)}
                  else={
                    <View class="flex-row items-center gap-3 flex-1">
                      <Graph
                        row={lanes().get(c().sha)!}
                        index={rawIndex(c().sha)}
                        width={graphWidth()}
                        folded
                      />
                      <Icon name="UnfoldVertical" size={12} color={colors().muted} />
                      <Label
                        text={String(summaries().get(c().sha)?.length ?? 0) + " " + t("commits")}
                        tone="accent"
                        size="meta"
                      />
                    </View>
                  }
                >
                  <If
                    when={index() >= windowRows().first && index() <= windowRows().last}
                    else={<Label text={c().title || "(no subject)"} size="meta" grow />}
                  >
                    <If
                      when={showGraph() && lanes().has(c().sha)}
                      else={
                        <Icon
                          name={c().parents.length > 1 ? "GitMerge" : "GitCommitHorizontal"}
                          color={colors().accent}
                        />
                      }
                    >
                      <View
                        accessibilityLabel="Commit graph"
                        onMouseEnter={() => hover.set(c().sha)}
                        onMouseLeave={() => {
                          if (hover() === c().sha) hover.set("");
                        }}
                        tooltip={
                          <Hint
                            label={[
                              describe(c().sha),
                              ...c().parents.map(
                                (id, i) =>
                                  t("Parent") +
                                  " " +
                                  (i + 1) +
                                  " · " +
                                  describe(id) +
                                  (i < 2 && c().parents.length > 1 ? (i ? "  ⇧→" : "  ⇧←") : ""),
                              ),
                            ].join("\n")}
                          />
                        }
                        role="image"
                        testID={"graph:" + shortSha(c().sha)}
                        onContextMenu={(e) => rowMenu(c(), e)}
                      >
                        <Graph
                          index={rawIndex(c().sha)}
                          focus={focus()}
                          row={lanes().get(c().sha)!}
                          width={graphWidth()}
                          head={c().sha === p.w.headSha()}
                        />
                      </View>
                    </If>
                    <If when={c().sha === p.w.headSha() || badges().has(c().sha)}>
                      <RefBadges
                        lane={lanes().get(c().sha)?.tone}
                        narrow={narrow()}
                        showHistory={
                          p.w.fileScope() ? undefined : (full) => p.w.showRefHistory(full)
                        }
                        context={p.w.fileScope() ? undefined : refActions}
                        head={c().sha === p.w.headSha()}
                        items={badges().get(c().sha) ?? []}
                        wide={wide()}
                      />
                    </If>
                    <If when={stashes().get(c().sha)}>
                      {(stash) => (
                        <Label
                          text={"stash@{" + stash().index + "}"}
                          tone="accent"
                          size="small"
                          bold
                        />
                      )}
                    </If>
                    <Label text={c().title || "(no subject)"} size="meta" grow />
                    <If when={showAuthor()}>
                      <View style={{ width: author.value() }}>
                        <Label text={c().author} size="meta" tone="muted" />
                      </View>
                    </If>
                    <If when={showDate()}>
                      <View
                        style={{ width: dateWidth() }}
                        tooltip={<Hint label={formatDate(c().time, true, "Absolute")} />}
                      >
                        <Label
                          text={formatDate(
                            c().time,
                            false,
                            wide() ? settings().date : narrow() ? "Relative" : "Compact",
                          )}
                          size="meta"
                          tone="muted"
                        />
                      </View>
                    </If>
                    <If when={wide()}>
                      <View style={{ width: shaWidth() }}>
                        <HistorySha value={stashes().get(c().sha)?.oid ?? c().sha} />
                      </View>
                    </If>
                  </If>
                </If>
              </View>
            )}
          </List>
          <If when={p.w.tab() === "Commit" && rowsHeight() < listHeight()}>
            <View
              class="absolute inset-x-0 bottom-0"
              style={{ top: rowsHeight() }}
              onPress={() => p.w.leaveCommit()}
            />
          </If>
        </View>
      </View>
    </View>
  );
}
