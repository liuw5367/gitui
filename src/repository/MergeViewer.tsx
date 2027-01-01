import { command } from "../settings/commands";
import { buttonGroups } from "../ui/menu";
import { MenuTrigger } from "../ui/MenuTrigger";
import { diffStyles } from "../ui/diff/display";
import { mergeScroll } from "../ui/diff/mergeScroll";
import { WrapButton } from "../ui/diff/WrapButton";
import { saveCodeStyle } from "../settings/code";
import { shortcut } from "../settings/shortcuts";
import { chinese, t } from "../settings/i18n";
import { settings } from "../settings/store";
import { cleanup, computed, effect, signal, View } from "nsh";
import { DiffView, Editor, type DiffViewRef, type EditorRef } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { SelectControl } from "../ui/Select";
import { CopyButton } from "../ui/Copy";
import { simpleCandidate } from "../git/mergeEdits";
import { applyBlocks, resolveFile, type Choice, type Conflict } from "../git/conflicts";
import { loadConflictSources, type ConflictSources } from "../git/conflictSources";
import {
  assemble,
  blockResult,
  resultRanges,
  autoPick,
  chooseSide,
  selectionSides,
  sideSelection,
  hasConflictMarkers,
  unresolvedBlocks,
  resultSelection,
  type MergeSource,
  type SidePicks,
} from "../git/mergeBlocks";
import {
  initialSpans,
  locateLines,
  replaceBlock,
  trackSpans,
  type BlockSpan,
} from "../git/fullResult";
import type { Workbench } from "./workbench";

// 冲突工具栏与 Viewer 标题栏同排显示；交互图标和 DiffToolbar 保持一致。
export type MergeHeader = {
  remaining: () => number;
  destinations: () => { id: string; label: string }[];
  navigate: (id: string) => void;
  index: () => number;
  total: () => number;
  canPrevious: () => boolean;
  canNext: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  compare: () => boolean;
  synced: () => boolean;
  toggleSync: () => void;
  expanded: () => boolean;
  previous: () => void;
  next: () => void;
  undo: () => void;
  redo: () => void;
  toggleCompare: () => void;
  toggleExpanded: () => void;
  wrap: () => boolean;
  toggleWrap: () => void;
};
export const mergeHeader = signal<MergeHeader | null>(null);

export function MergeHeaderTools(p: { state: MergeHeader }) {
  const s = p.state;
  return (
    <View class="flex-row items-center gap-0.5">
      <MenuTrigger
        small
        tone={s.remaining() ? "modified" : "positive"}
        text={
          s.remaining()
            ? chinese()
              ? s.remaining() + " 处未解决"
              : s.remaining() + " unresolved"
            : t("Ready to apply")
        }
        accessibilityLabel="Conflict navigation"
        items={s.destinations()}
        onSelect={(e) => s.navigate(e.id)}
      />
      <Button compact icon="Undo2" label="Undo block" disabled={!s.canUndo()} action={s.undo} />
      <Button compact icon="Redo2" label="Redo block" disabled={!s.canRedo()} action={s.redo} />
      <Button
        compact
        label="Previous conflict"
        icon="ArrowUp"
        disabled={!s.canPrevious()}
        action={s.previous}
      />
      <View testID="merge-change-position">
        <Label text={s.index() + 1 + " / " + s.total()} mono size="small" tone="muted" />
      </View>
      <Button
        compact
        label="Next conflict"
        icon="ArrowDown"
        disabled={!s.canNext()}
        action={s.next}
      />
      <Button
        compact
        icon={s.compare() ? "Columns3" : "Rows2"}
        selected={s.compare()}
        label={s.compare() ? "Focus result" : "Compare all panes"}
        action={s.toggleCompare}
      />
      <If when={s.compare()}>
        <Button
          compact
          icon="ArrowDownUp"
          selected={s.synced()}
          label={s.synced() ? "Unlink scrolling" : "Link scrolling"}
          action={s.toggleSync}
        />
      </If>
      <WrapButton wrap={s.wrap()} toggle={s.toggleWrap} />
      <Button
        compact
        icon={s.expanded() ? "FoldVertical" : "UnfoldVertical"}
        selected={s.expanded()}
        label={s.expanded() ? "Collapse Unchanged Lines" : "Show Full File"}
        action={s.toggleExpanded}
      />
    </View>
  );
}

// 冲突文件始终以整文件三栏对比呈现：中栏可编辑全文，左右分隔区为每个未决块提供原位箭头和忽略。
export function MergeViewer(p: { w: Workbench; conflict: Conflict; source: MergeSource }) {
  const { w, conflict, source } = p;
  const path = conflict.file.path;
  const review = w.historyMerge();
  const history = review?.plan.conflicts[review.index] === conflict ? review : null;
  const saved = w.mergeDrafts.get(path);
  const stale = signal(!!saved && (saved.text !== source.text || saved.stages !== conflict.stages));
  const draft = stale() ? undefined : saved;

  const picks = signal<(SidePicks | undefined)[]>(
    draft?.picks ?? source.blocks.map((block) => selectionSides(autoPick(block))),
  );
  const selections = computed(() => picks().map(sideSelection));
  const full = signal(draft?.full ?? assemble(source, selections()));
  const fullSpans = signal<BlockSpan[]>(
    draft?.spans?.slice() ??
      (draft?.full !== undefined
        ? trackSpans(assemble(source, selections()), draft.full, initialSpans(source, selections()))
        : initialSpans(source, selections())),
  );
  // 受控 value 替换后 NSH 可能回发相同文本的 onChange，用 expectedText 区分手动编辑。
  const expectedText = signal<string | null>(null);
  const confirm = signal(false);
  const fileChoice = signal<Choice | null>(null);
  const compare = signal(true);
  const previewMode = signal(!history && w.compareConflict() ? "Compare sides" : "Merge view");
  const reviewing = () => previewMode().startsWith("Result vs ");
  const reviewBase = () => previewMode() === "Result vs base";
  const reviewRight = () => previewMode() === "Result vs right";
  const inspecting = () => previewMode() !== "Merge view";
  const expanded = signal(true);
  const prefs = w.diffOptions;
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  const locked = () => inspecting() || busy() || confirm() || stale() || fileChoice() !== null;

  function resolvedAfter(i: number, list: (SidePicks | undefined)[], spans: BlockSpan[]) {
    return resultSelection(list[i], spans[i], full()) !== undefined;
  }
  const resolvedAt = (i: number) => resolvedAfter(i, picks(), fullSpans());
  const index = signal(
    (() => {
      const saved = draft?.index;
      if (saved !== undefined && saved >= 0 && saved < source.blocks.length && !resolvedAt(saved))
        return saved;
      const first = source.blocks.findIndex((_, i) => !resolvedAt(i));
      return first >= 0 ? first : (saved ?? 0);
    })(),
  );
  const remaining = () => unresolvedBlocks(source, picks(), fullSpans(), full());
  const automatic = (i: number) =>
    !!picks()[i]?.automatic && !fullSpans()[i].manual && resolvedAt(i);
  const autoCount = computed(() => source.blocks.filter((_, i) => automatic(i)).length);
  function resolution(i: number) {
    if (!resolvedAt(i)) return t("Unresolved");
    if (automatic(i)) return t("Auto merged");
    if (fullSpans()[i].manual || !fullSpans()[i].reliable) return t("Edited");
    const selection = selections()[i],
      block = source.blocks[i];
    if (selection === "Left") return t("Accepted left");
    if (selection === "Right") return t("Accepted right");
    if (selection === "Both") return t("Accepted both");
    if (selection && selection.text === block.base) return t("Kept base");
    if (selection && selection.text === block.right + block.left) return t("Accepted both");
    return t("Edited");
  }
  const leftoverMarkers = () => hasConflictMarkers(full());

  function remember() {
    w.mergeDrafts.set(path, {
      remaining: remaining(),
      text: source.text,
      stages: conflict.stages,
      index: index(),
      picks: picks(),
      full: full(),
      spans: fullSpans(),
    });
    w.draftVersion.update((n) => n + 1);
  }

  const rebase = conflict.operation?.kind === "Rebase";
  const sources = signal<ConflictSources | null>(null);
  effect(() => {
    const operation = conflict.operation;
    if (!operation || !conflict.incoming) return;
    const target = conflict.incoming;
    let active = true;
    void w.read(
      "Conflict sources",
      (git) => loadConflictSources(git, { ...operation, target }, w.refs()),
      (data) => {
        if (active) sources.set(data);
      },
    );
    return () => {
      active = false;
    };
  });
  function sourceInfo(left: boolean) {
    return sources()?.[left ? "head" : "target"];
  }
  function sourceLabel(left: boolean) {
    if (history)
      return left
        ? "HEAD · " + history.plan.request.state.head.slice(0, 8)
        : t(
            history.plan.request.action === "Revert Selected Changes"
              ? "Parent revision"
              : "Selected revision",
          ) +
            " · " +
            conflict.incoming?.slice(0, 8);
    const title = left ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs";
    const info = sourceInfo(left);
    const sha = info?.sha ?? (left ? conflict.operation?.head : conflict.incoming);
    return title + (sha ? " · " + (info?.branch ? info.branch + " " : "") + sha.slice(0, 8) : "");
  }

  let fullEditor: EditorRef | undefined;
  const offsets = [signal(0), signal(0), signal(0)];
  const synced = signal(true);
  const sides = new Map<number, DiffViewRef>();
  const locate = computed(() => locateLines(full()));
  const sideRows = (side: "Left" | "Right") =>
    resultRanges(
      source,
      source.blocks.map(() => side),
    ).flatMap((r) => [r.start.line, r.end.line]);
  const leftRows = sideRows("Left"),
    rightRows = sideRows("Right");
  const rows = computed(() => [
    leftRows,
    fullSpans().flatMap((span) => [locate()(span.start).line, locate()(span.end).line]),
    rightRows,
  ]);
  const approximate = () => prefs().wrap || !expanded() || fullSpans().some((s) => !s.reliable);
  const linked = mergeScroll(
    rows,
    () => prefs().size + prefs().spacing,
    approximate,
    (i, y) => offsets[i].set(y),
    () => synced() && compare(),
  );
  let navigation: ReturnType<typeof setTimeout> | undefined;
  function claim(i: number) {
    if (navigation !== undefined) clearTimeout(navigation);
    linked.claim(i);
  }
  function position(i: number, auto = false) {
    if (navigation !== undefined) clearTimeout(navigation);
    linked.suspend();
    // 受控正文先提交给原生控件，再按同一块的位置分别定位，避免旧布局反推新视口。
    navigation = setTimeout(() => {
      navigation = undefined;
      if (!compare() || approximate()) {
        fullEditor?.scrollToLine(rows()[1][2 * i]);
        if (compare())
          for (const [pane, node] of sides)
            node.revealLine(pane === 0 ? "old" : "new", rows()[pane][2 * i], {
              vertical: auto ? "nearest" : "center",
            });
      } else linked.jump(i, auto);
      if (prefs().wrap) scheduleWrappedTops();
    }, 16);
  }
  function jump(i: number, auto = false) {
    const next = Math.max(0, Math.min(source.blocks.length - 1, i));
    index.set(next);
    position(next, auto);
    // 单纯浏览不会产生未保存草稿或触发退出警告。
    if (auto || w.mergeDrafts.has(path)) remember();
  }
  function move(delta: number) {
    if (!locked()) jump(index() + delta);
  }
  // 历史补丁冲突也有独立的合并视图，只让最上层的合并视图处理导航。
  const canMove = () =>
    !locked() && (history ? w.historyMerge() === history && !w.promptOpen() : w.canNavigate());
  shortcut("nextConflict", () => move(1), undefined, canMove);
  shortcut("previousConflict", () => move(-1), undefined, canMove);

  // 完整结果中每个冲突块的位置在软换行时通过原生 rangeBounds 取得，换行关闭时按行高计算。
  const wrappedTops = signal<Record<number, number> | null>(null);
  let topTimer: ReturnType<typeof setTimeout> | undefined;
  let topSerial = 0;
  function scheduleWrappedTops() {
    topSerial++;
    if (topTimer !== undefined) clearTimeout(topTimer);
    topTimer = undefined;
    if (!prefs().wrap) {
      wrappedTops.set(null);
      return;
    }
    topTimer = setTimeout(() => {
      topTimer = undefined;
      void measureWrappedTops();
    }, 30);
  }
  async function measureWrappedTops() {
    const editor = fullEditor;
    if (!editor || !prefs().wrap) return;
    const serial = ++topSerial;
    const spans = fullSpans(),
      jobs: {
        i: number;
        range: { start: { line: number; column: number }; end: { line: number; column: number } };
      }[] = [];
    try {
      const visible = await editor.visibleRange();
      if (serial !== topSerial || editor !== fullEditor) return;
      source.blocks.forEach((_, i) => {
        if (resolvedAt(i) || !spans[i]?.reliable || spans[i].manual) return;
        const position = locate()(spans[i].start);
        if (position.line >= visible.start.line && position.line <= visible.end.line)
          jobs.push({ i, range: { start: position, end: position } });
      });
      const boxes = await Promise.all(jobs.map((job) => editor.rangeBounds(job.range)));
      if (serial !== topSerial) return;
      const next: Record<number, number> = {};
      jobs.forEach((job, k) => {
        const bounds = boxes[k]?.[0]?.bounds;
        if (bounds) next[job.i] = bounds.origin.y;
      });
      wrappedTops.set(next);
    } catch {
      if (serial === topSerial) wrappedTops.set({});
    }
  }
  const viewport = signal(0);
  function blockTop(i: number): number | null {
    const span = fullSpans()[i];
    if (!span?.reliable) return null;
    if (prefs().wrap) return wrappedTops()?.[i] ?? null;
    const step = prefs().size + prefs().spacing;
    const top = locate()(span.start).line * step - offsets[1]();
    return top < -step || (viewport() > 0 && top >= viewport()) ? null : Math.max(0, top);
  }
  effect(() => {
    prefs().wrap;
    fullSpans();
    picks();
    scheduleWrappedTops();
  });
  cleanup(() => {
    if (topTimer !== undefined) clearTimeout(topTimer);
    if (navigation !== undefined) clearTimeout(navigation);
    linked.clear();
    sides.clear();
    topSerial++;
    fullEditor = undefined;
  });

  type Step = { i: number; before: SidePicks | undefined; after: SidePicks | undefined };
  const undo = signal<Step[]>([]);
  const redo = signal<Step[]>([]);
  const canUndo = () => !locked() && !!undo().length && !!fullSpans()[undo().at(-1)!.i]?.reliable;
  const canRedo = () => !locked() && !!redo().length && !!fullSpans()[redo().at(-1)!.i]?.reliable;
  function blockPick(i: number, pick: SidePicks | undefined, record = true) {
    if (busy() || confirm() || stale() || fileChoice() !== null) return;
    const span = fullSpans()[i];
    if (!span?.reliable || span.manual) return;
    index.set(i);
    const before = picks()[i],
      selection = sideSelection(pick),
      block = source.blocks[i];
    const replacement =
      selection === undefined
        ? (block.base ?? source.text.slice(block.start, block.end))
        : blockResult(source, i, selection);
    const replaced = replaceBlock(full(), i, replacement, fullSpans());
    linked.suspend();
    expectedText.set(replaced.text);
    fullSpans.set(replaced.spans);
    full.set(replaced.text);
    const next = picks().slice();
    next[i] = pick;
    picks.set(next);
    if (record) {
      undo.set([...undo().slice(-49), { i, before, after: pick }]);
      redo.set([]);
      // 显式解决整块后按设置自动定位下一处未解决块；只忽略单侧不跳转。
      if (settings().git.autoAdvance && selection !== undefined) {
        let target = -1;
        for (let step = 1; step <= source.blocks.length; step++) {
          const candidate = (i + step) % source.blocks.length;
          if (!resolvedAfter(candidate, next, replaced.spans)) {
            target = candidate;
            break;
          }
        }
        if (target >= 0) {
          jump(target, true);
          return;
        }
      }
    }
    position(i, true);
    remember();
  }
  function takeBlock(i: number, left: boolean) {
    blockPick(i, left ? { left: "accept", right: "ignore" } : { left: "ignore", right: "accept" });
  }
  function ignoreSide(i: number, left: boolean) {
    const pick = chooseSide(picks()[i], left ? "left" : "right", "ignore");
    if (pick.left === "ignore" && pick.right === "ignore") {
      const base = source.blocks[i].base;
      if (base !== undefined) blockPick(i, selectionSides({ text: base }));
      return;
    }
    blockPick(i, pick);
  }
  function replay(forward: boolean) {
    if (locked()) return;
    const from = forward ? redo : undo,
      to = forward ? undo : redo,
      step = from().at(-1);
    if (!step || !fullSpans()[step.i]?.reliable) return;
    from.set(from().slice(0, -1));
    to.set([...to(), step]);
    blockPick(step.i, forward ? step.after : step.before, false);
    jump(step.i);
  }
  function edit(value: string) {
    if (value === expectedText()) {
      expectedText.set(null);
      return;
    }
    expectedText.set(null);
    if (confirm() || busy() || stale() || fileChoice() !== null || value === full()) return;
    const updated = trackSpans(full(), value, fullSpans());
    // 原生编辑器负责文本撤销，块撤销仅保留未被手工修改的区间。
    undo.set(undo().filter(({ i }) => updated[i].reliable && !updated[i].manual));
    redo.set([]);
    fullSpans.set(updated);
    full.set(value);
    remember();
    if (prefs().wrap) scheduleWrappedTops();
  }

  const commonText = assemble(
    source,
    source.blocks.map(() => ({ text: "" })),
  );
  const leftText = assemble(
    source,
    source.blocks.map(() => "Left" as const),
  );
  const rightText = assemble(
    source,
    source.blocks.map(() => "Right" as const),
  );

  function contextSide(left: boolean) {
    const i = left ? 0 : 2;
    return (
      <View
        class="flex-1"
        style={{ backgroundColor: colors().canvas }}
        onWheel={() => claim(i)}
        onMouseMove={(e) => {
          if (e.pressedButton) claim(i);
        }}
        onFocusIn={() => claim(i)}
      >
        <View
          class="flex-row items-center gap-1 px-2"
          style={{ height: 32, backgroundColor: colors().sidebar }}
          tooltip={
            sourceInfo(left)?.subject ? <Hint label={sourceInfo(left)!.subject!} /> : undefined
          }
        >
          <Label bold size="meta" grow text={t(sourceLabel(left))} />
          <If when={sourceInfo(left)?.sha}>
            {(sha) => <CopyButton tiny label={"Copy SHA " + sha()} text={sha()} />}
          </If>
        </View>
        <DiffView
          class="flex-1"
          accessibilityLabel={left ? "Left context" : "Right context"}
          ref={(node) => {
            sides.set(i, node);
            linked.attach(i, node);
            position(index());
          }}
          onScroll={(e) => linked.scroll(i, e)}
          oldValue={left ? leftText : commonText}
          newValue={left ? commonText : rightText}
          language={path}
          layout="unified"
          expandAll={expanded()}
          contextLines={prefs().context}
          indicators="classic"
          styles={diffStyles()}
          inline={prefs().inline}
          fontFamily={prefs().family}
          fontSize={prefs().size}
          lineHeight={prefs().size + prefs().spacing}
          lineNumbers={prefs().numbers}
          softWrap={prefs().wrap}
          highlighting={prefs().syntax}
        />
      </View>
    );
  }
  function connector(left: boolean) {
    return (
      <View
        class="shrink relative overflow-hidden"
        onLayout={(e) => viewport.set(e.bounds.size.height)}
        style={{ width: 24, marginTop: 32, backgroundColor: colors().canvas }}
      >
        <Each of={source.blocks.map((_, i) => i)}>
          {(i) => {
            const id = i();
            const visible = () =>
              !resolvedAt(id) &&
              !fullSpans()[id]?.manual &&
              !!fullSpans()[id]?.reliable &&
              blockTop(id) !== null;
            const top = () => blockTop(id) ?? 0;
            // 两个短块挨得太近时保留箭头，忽略操作仍可从块菜单执行。
            const roomForIgnore = () => {
              const next = blockTop(id + 1);
              return next === null || next - top() >= 38;
            };
            const state = () => picks()[id]?.[left ? "left" : "right"];
            return (
              <If when={visible()}>
                <View
                  class="absolute items-center gap-0.5"
                  style={{ top: top(), left: 0, width: 24 }}
                >
                  <Button
                    compact
                    tiny
                    icon={left ? "ArrowRight" : "ArrowLeft"}
                    label={left ? "Accept left block" : "Accept right block"}
                    selected={state() === "accept"}
                    action={() => takeBlock(id, left)}
                  />
                  <If when={roomForIgnore()}>
                    <Button
                      compact
                      tiny
                      icon="X"
                      label={left ? "Ignore left block" : "Ignore right block"}
                      tone={state() === "ignore" ? "negative" : undefined}
                      disabled={
                        source.blocks[id].base === undefined &&
                        picks()[id]?.[left ? "right" : "left"] === "ignore"
                      }
                      action={() => ignoreSide(id, left)}
                    />
                  </If>
                </View>
              </If>
            );
          }}
        </Each>
      </View>
    );
  }
  function marks() {
    const c = colors(),
      text = full();
    if (!text) return [];
    return fullSpans().flatMap((span, i) => {
      if (!span.reliable || span.end <= span.start) return [];
      const start = locate()(span.start),
        end = locate()(span.end - 1),
        resolved = resolvedAt(i);
      const color = span.manual ? c.modified : resolved ? c.positive : c.modified;
      return [
        {
          range: { start, end: { line: end.line, column: end.column + 1 } },
          lineStyle: {
            backgroundColor: span.manual || !resolved ? c.selected : c.addition,
          },
          gutter: { style: { backgroundColor: color } },
          overviewRuler: { style: { backgroundColor: color } },
        },
      ];
    });
  }
  const editableBlock = () =>
    !locked() && fullSpans()[index()]?.reliable && !fullSpans()[index()]?.manual;
  const candidate = computed(() => simpleCandidate(source.blocks[index()]));
  function chooseResult(id: string) {
    if (!editableBlock()) return;
    const i = index(),
      b = source.blocks[i];
    if (id === "ignoreLeft" || id === "ignoreRight") ignoreSide(i, id === "ignoreLeft");
    else if (id === "Left" || id === "Right" || id === "Both") blockPick(i, selectionSides(id));
    else if (id === "reverse") blockPick(i, selectionSides({ text: b.right + b.left }));
    else if (id === "base" && b.base !== undefined) blockPick(i, selectionSides({ text: b.base }));
    else if (id === "reset") blockPick(i, selectionSides(undefined));
    else if (id === "simple" && candidate() !== undefined)
      blockPick(i, selectionSides({ text: candidate()! }));
    else if (id === "auto") blockPick(i, selectionSides(autoPick(b)));
  }
  const canSuggest = () => w.canNavigate() && !!editableBlock() && !resolvedAt(index());
  command(
    "mergeSuggestion",
    () => chooseResult("simple"),
    () => canSuggest() && candidate() !== undefined,
  );
  command(
    "autoMerge",
    () => chooseResult("auto"),
    () => canSuggest() && !!autoPick(source.blocks[index()]),
  );
  function blockActions() {
    const b = source.blocks[index()];
    const accept = [
      { id: "Left", label: t("Accept left block") },
      { id: "Right", label: t("Accept right block") },
    ];
    const both = [
      { id: "Both", label: t("Both: left then right") },
      { id: "reverse", label: t("Both: right then left") },
    ];
    const ignore: { id: string; label: string }[] = [];
    if (!resolvedAt(index())) {
      const p = picks()[index()];
      if (b.base !== undefined || p?.right !== "ignore")
        ignore.push({ id: "ignoreLeft", label: t("Ignore left block") });
      if (b.base !== undefined || p?.left !== "ignore")
        ignore.push({ id: "ignoreRight", label: t("Ignore right block") });
    }
    const items: { id: string; label: string }[] = [];
    if (b.base !== undefined) items.push({ id: "base", label: t("Keep base") });
    if (autoPick(b)) items.push({ id: "auto", label: t("Auto merge") });
    return buttonGroups(accept, both, ignore, items, [
      { id: "reset", label: t("Reset block"), destructive: true },
    ]);
  }
  function center() {
    return (
      <View
        class="flex-1"
        style={{ backgroundColor: colors().canvas }}
        onWheel={() => claim(1)}
        onMouseMove={(e) => {
          if (e.pressedButton) claim(1);
        }}
        onFocusIn={() => claim(1)}
      >
        <View
          class="flex-row items-center px-2"
          style={{ height: 32, backgroundColor: colors().sidebar }}
        >
          <Label
            text={resolvedAt(index()) ? resolution(index()) : t("Result")}
            bold
            size="meta"
            grow
          />
          <If when={editableBlock()}>
            <If when={candidate() !== undefined && !resolvedAt(index())}>
              <Button
                compact
                small
                label="Merge suggestion"
                action={() => chooseResult("simple")}
              />
            </If>
            <MenuTrigger
              small
              text={t("Block") + " " + (index() + 1)}
              tone="accent"
              accessibilityLabel="Block actions"
              items={blockActions()}
              onSelect={(e) => chooseResult(e.id)}
            />
          </If>
        </View>
        <Editor
          class="flex-1"
          ref={(ref) => {
            fullEditor = ref;
            linked.attach(1, ref);
            position(index());
          }}
          onScroll={(e) => {
            linked.scroll(1, e);
            if (prefs().wrap) scheduleWrappedTops();
          }}
          scrollBeyondLastLine={false}
          accessibilityLabel="Result"
          activeLine={false}
          readOnly={busy() || confirm() || stale() || fileChoice() !== null}
          placeholder={t("Empty")}
          value={full()}
          onChange={(e) => edit(e.value)}
          decorations={marks()}
          language={path}
          softWrap={prefs().wrap}
          lineNumbers={prefs().numbers}
          highlighting={prefs().syntax}
          fontFamily={prefs().family}
          fontSize={prefs().size}
          lineHeight={prefs().size + prefs().spacing}
        />
      </View>
    );
  }
  const needsReview = () => fullSpans().some((s) => (s.manual || !s.reliable) && !s.reviewed);
  function reviewManual() {
    if (locked() || leftoverMarkers()) return;
    fullSpans.set(fullSpans().map((s) => (s.manual || !s.reliable ? { ...s, reviewed: true } : s)));
    remember();
  }
  const canApply = () => !busy() && !stale() && !remaining() && !leftoverMarkers();
  function apply() {
    if (!canApply()) return;
    if (history) {
      if (w.historyMerge() === history) {
        confirm.set(false);
        void w.resolveHistory(full());
      }
      return;
    }
    if (w.preview().conflict !== conflict) return;
    const selected = picks().map((pick, i) => resultSelection(pick, fullSpans()[i], full())),
      text = full();
    confirm.set(false);
    void w.resolveConflict(path, "Apply result", (git) =>
      applyBlocks(git, conflict, selected, text),
    );
  }
  const canAcceptFile = () =>
    !!conflict.operation &&
    !!conflict.incoming &&
    !busy() &&
    !stale() &&
    !confirm() &&
    fileChoice() === null;
  function startAccept(left: boolean) {
    if (!canAcceptFile()) return;
    fileChoice.set(left ? "Accept Yours" : "Accept Theirs");
  }
  function confirmAccept() {
    const action = fileChoice();
    if (!action || busy() || stale() || w.preview().conflict !== conflict) return;
    fileChoice.set(null);
    void w.resolveConflict(path, action, (git) => resolveFile(git, conflict, action));
  }
  function fileAcceptMessage(action: Choice) {
    const version = action === "Accept Yours" ? conflict.ours : conflict.theirs;
    return (
      (w.mergeDrafts.has(path) ? t("Discard merge draft?") + " " : "") +
      (version ? "Overwrite local edits and stage " : "Delete and stage removal of ") +
      path
    );
  }
  function toolbar() {
    return (
      <>
        <View class="flex-1" />
        <If when={needsReview()}>
          <Button
            label="Confirm manual edits"
            disabled={locked() || leftoverMarkers()}
            action={reviewManual}
          />
        </If>
        <If when={conflict.operation && conflict.incoming}>
          <MenuTrigger
            text={t("Whole file")}
            tone="accent"
            accessibilityLabel="Whole file"
            disabled={!canAcceptFile()}
            items={["Accept left file", "Accept right file"].map((id) => ({ id, label: t(id) }))}
            onSelect={(e) => startAccept(e.id === "Accept left file")}
          />
        </If>
        <Button
          primary
          label="Apply result"
          disabled={!canApply()}
          action={() => confirm.set(true)}
        />
      </>
    );
  }
  function applyConfirmBar() {
    return (
      <>
        <Label
          grow
          text={
            history
              ? t(
                  history.index + 1 < history.plan.conflicts.length
                    ? "Keep result and continue?"
                    : "Apply selected changes without staging?",
                )
              : "Replace and stage " + path + "?"
          }
          tone="negative"
        />
        <Button secondary label="Cancel" action={() => confirm.set(false)} />
        <Button primary label="Confirm result" disabled={!canApply()} action={apply} />
      </>
    );
  }
  function fileConfirmBar(action: Choice) {
    return (
      <>
        <Label grow text={fileAcceptMessage(action)} tone="negative" />
        <Button secondary label="Cancel" action={() => fileChoice.set(null)} />
        <Button
          primary
          label={action === "Accept Yours" ? "Confirm accept left" : "Confirm accept right"}
          disabled={busy() || stale()}
          action={confirmAccept}
        />
      </>
    );
  }
  const headerState: MergeHeader = {
    remaining: () => remaining(),
    destinations: () => [
      ...(autoCount() ? [{ id: "automatic", label: t("Auto merged") + " · " + autoCount() }] : []),
      ...(source.blocks.length - remaining() - autoCount()
        ? [
            {
              id: "resolved",
              label:
                t("Resolved manually") + " · " + (source.blocks.length - remaining() - autoCount()),
            },
          ]
        : []),
      ...(remaining()
        ? [
            { id: "previous", label: t("Previous unresolved") },
            { id: "next", label: t("Next unresolved") },
          ]
        : []),
      ...source.blocks.map((block, i) => ({
        id: String(i),
        label: (resolvedAt(i) ? "✓ " : "") + (i + 1) + " · L" + block.line + " · " + resolution(i),
      })),
    ],
    navigate: (id) => {
      if (locked()) return;
      if (id === "automatic" || id === "resolved") {
        for (let step = 1; step <= source.blocks.length; step++) {
          const i = (index() + step) % source.blocks.length;
          if (resolvedAt(i) && automatic(i) === (id === "automatic")) return jump(i);
        }
        return;
      }
      if (id === "previous" || id === "next") {
        const n = source.blocks.length;
        for (let step = 1; step <= n; step++) {
          const i = (index() + (id === "previous" ? -step : step) + n) % n;
          if (!resolvedAt(i)) return jump(i);
        }
      } else jump(Number(id));
    },
    index: () => index(),
    total: () => source.blocks.length,
    canPrevious: () => !locked() && index() > 0,
    canNext: () => !locked() && index() < source.blocks.length - 1,
    canUndo,
    canRedo,
    compare: () => compare(),
    expanded: () => expanded(),
    previous: () => move(-1),
    next: () => move(1),
    undo: () => replay(false),
    redo: () => replay(true),
    synced,
    toggleSync: () => {
      synced.set(!synced());
      if (synced()) position(index());
    },
    toggleCompare: () => {
      compare.set(!compare());
      if (!compare()) {
        sides.clear();
        linked.detach(0);
        linked.detach(2);
      }
      position(index());
    },
    toggleExpanded: () => expanded.set(!expanded()),
    wrap: () => prefs().wrap,
    toggleWrap: () => {
      void saveCodeStyle({ ...prefs(), wrap: !prefs().wrap }).catch(() => {
        w.errors.update((errors) => ({
          ...errors,
          DiffSettings: "Could not save Diff settings",
        }));
      });
    },
  };
  // 只在当前实例未过期时向 Viewer 标题栏提供工具栏，卸载或过期时让出位置。
  effect(() => {
    if (history) return;
    if (stale() || inspecting()) {
      mergeHeader.set(null);
      return;
    }
    mergeHeader.set(headerState);
    return () => {
      if (mergeHeader() === headerState) mergeHeader.set(null);
    };
  });
  return (
    <If
      when={!stale()}
      else={
        <View class="flex-1 gap-2 p-3">
          <Label text={t("File changed. Previous draft cannot be applied.")} tone="negative" />
          <Button
            label="Discard old draft"
            action={() => {
              w.mergeDrafts.delete(path);
              w.draftVersion.update((n) => n + 1);
              stale.set(false);
            }}
          />
        </View>
      }
    >
      <View class="flex-1 gap-1">
        <If when={history && !inspecting()}>
          <View class="flex-row items-center px-2">
            <Label grow bold text={path} />
            <MergeHeaderTools state={headerState} />
          </View>
        </If>
        <If
          when={inspecting()}
          else={
            <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
              <If when={compare()}>{contextSide(true)}</If>
              {connector(true)}
              {center()}
              {connector(false)}
              <If when={compare()}>{contextSide(false)}</If>
            </View>
          }
        >
          <View class="flex-1">
            <If
              when={previewMode() === "Common ancestor"}
              else={
                <View class="flex-1">
                  <View class="flex-row items-center px-2 h-8">
                    <Label
                      grow
                      text={reviewBase() ? t("Common ancestor") : sourceLabel(!reviewRight())}
                      bold
                      size="meta"
                    />
                    <Label
                      grow
                      text={reviewing() ? t("Result") : sourceLabel(false)}
                      bold
                      size="meta"
                    />
                  </View>
                  <DiffView
                    class="flex-1"
                    accessibilityLabel={reviewing() ? "Review result" : "Conflict file diff"}
                    language={path}
                    oldValue={
                      reviewBase()
                        ? conflict.ancestor
                        : reviewRight()
                          ? (conflict.theirs?.text ?? rightText)
                          : (conflict.ours?.text ?? leftText)
                    }
                    newValue={reviewing() ? full() : (conflict.theirs?.text ?? rightText)}
                    layout="split"
                    expandAll
                    styles={diffStyles()}
                    softWrap={prefs().wrap}
                    fontFamily={prefs().family}
                    fontSize={prefs().size}
                    lineHeight={prefs().size + prefs().spacing}
                    lineNumbers={prefs().numbers}
                    highlighting={prefs().syntax}
                  />
                </View>
              }
            >
              <Editor
                class="flex-1"
                readOnly
                accessibilityLabel="Common ancestor"
                language={path}
                value={conflict.ancestor ?? ""}
                lineNumbers={prefs().numbers}
                highlighting={prefs().syntax}
                fontFamily={prefs().family}
                fontSize={prefs().size}
                lineHeight={prefs().size + prefs().spacing}
                softWrap={prefs().wrap}
              />
            </If>
          </View>
        </If>
        <View
          class="flex-row items-center px-3 py-1 gap-2"
          style={{
            backgroundColor: colors().toolbar,
            borderTopWidth: 1,
            borderColor: colors().line,
          }}
        >
          <If when={!confirm() && !fileChoice()}>
            <SelectControl
              label="Conflict view"
              compact
              width={158}
              disabled={busy()}
              value={previewMode()}
              items={[
                "Merge view",
                "Compare sides",
                ...(conflict.ancestor !== undefined ? ["Common ancestor", "Result vs base"] : []),
                "Result vs left",
                "Result vs right",
              ].map((value) => ({ value, title: t(value) }))}
              change={(value) => {
                if (navigation !== undefined) clearTimeout(navigation);
                linked.clear();
                sides.clear();
                fullEditor = undefined;
                previewMode.set(value);
                if (value === "Merge view") position(index());
              }}
            />
          </If>
          <If
            when={!inspecting()}
            else={
              <>
                <View class="flex-1" />
                <Button
                  label="Back to merge"
                  action={() => {
                    previewMode.set("Merge view");
                    position(index());
                  }}
                />
              </>
            }
          >
            <If
              when={confirm()}
              else={
                <If when={fileChoice()} else={toolbar()}>
                  {(action) => fileConfirmBar(action())}
                </If>
              }
            >
              {applyConfirmBar()}
            </If>
          </If>
        </View>
      </View>
    </If>
  );
}
