import { diffStyles } from "../ui/diff/display";
import { mergeScroll } from "../ui/diff/mergeScroll";
import { MergeSide } from "../ui/diff/MergeSide";
import { WrapButton } from "../ui/diff/WrapButton";
import { saveCodeStyle } from "../settings/code";
import { shortcut } from "../settings/shortcuts";
import { chinese, t } from "../settings/i18n";
import { settings } from "../settings/store";
import { Canvas, cleanup, computed, effect, signal, View } from "nsh";
import { DiffView, Editor, type EditorRef } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { shade, surface } from "../ui/Dialog";
import { CopyButton } from "../ui/Copy";
import { applyBlocks, type Conflict } from "../git/conflicts";
import { loadConflictSources, type ConflictSources } from "../git/conflictSources";
import {
  assemble,
  blockResult,
  resultRanges,
  autoPick,
  chooseSide,
  selectionSides,
  sideSelection,
  type MergeSource,
  type Selection,
  type SidePicks,
} from "../git/mergeBlocks";
import {
  initialSpans,
  lineColumn,
  replaceBlock,
  trackSpans,
  type BlockSpan,
} from "../git/fullResult";
import type { Workbench } from "./workbench";

// 冲突工具栏与 Viewer 标题栏同排显示；状态由当前 MergeViewer 实例提供。
export type MergeHeader = {
  index: () => number;
  total: () => number;
  line: () => number;
  remaining: () => number;
  resolved: () => number;
  canPrevious: () => boolean;
  canNext: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  canLocate: () => boolean;
  showUnresolvedNav: () => boolean;
  base: () => ConflictSources["base"];
  complete: () => boolean;
  compare: () => boolean;
  toggleFullDisabled: () => boolean;
  wholeDisabled: () => boolean;
  previous: () => void;
  next: () => void;
  openList: () => void;
  undo: () => void;
  redo: () => void;
  locate: () => void;
  scan: (backward: boolean) => void;
  toggleCompare: () => void;
  toggleFull: () => void;
  wholeFile: () => void;
  wrap: () => boolean;
  toggleWrap: () => void;
};
export const mergeHeader = signal<MergeHeader | null>(null);

export function MergeHeaderTools(p: { state: MergeHeader; width: () => number }) {
  const s = p.state;
  const wide = () => p.width() >= 820;
  return (
    <View class="flex-row items-center gap-0.5">
      <Button
        compact
        label="Previous conflict"
        icon="ArrowUp"
        disabled={!s.canPrevious()}
        action={s.previous}
      />
      <View
        role="button"
        accessibilityLabel="Conflict list"
        class="flex-row items-center gap-0.5 rounded-md px-1 hover:bg-black/5 dark:hover:bg-white/10"
        onPress={s.openList}
      >
        <Label text={s.index() + 1 + " / " + s.total() + " · L" + s.line()} mono size="meta" />
        <Icon name="ChevronDown" size={11} color={colors().muted} />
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
        icon="RotateCcwClock"
        label="Undo block"
        disabled={!s.canUndo()}
        action={s.undo}
      />
      <Button compact icon="RefreshCw" label="Redo block" disabled={!s.canRedo()} action={s.redo} />
      <Button
        compact
        icon="Locate"
        label="Last changed block"
        disabled={!s.canLocate()}
        action={s.locate}
      />
      <If when={s.showUnresolvedNav()}>
        <Button compact label="Previous unresolved" icon="ArrowLeft" action={() => s.scan(true)} />
        <Button compact label="Next unresolved" icon="ChevronRight" action={() => s.scan(false)} />
      </If>
      <If when={wide()}>
        <Label
          text={chinese() ? `已解决 ${s.resolved()}` : `${s.resolved()} resolved`}
          tone="accent"
          size="meta"
        />
      </If>
      <Label
        text={chinese() ? `剩余 ${s.remaining()}` : `${s.remaining()} unresolved`}
        tone={s.remaining() ? "modified" : "accent"}
        size="meta"
      />
      <If when={s.complete()}>
        <Button
          compact
          icon={s.compare() ? "Maximize2" : "Columns2"}
          label={s.compare() ? "Focus result" : "Compare all panes"}
          action={s.toggleCompare}
        />
      </If>
      <WrapButton wrap={s.wrap()} toggle={s.toggleWrap} />
      <Button
        compact
        icon={s.complete() ? "Columns2" : "Maximize2"}
        label={s.complete() ? "Blocks" : "Full result"}
        disabled={s.toggleFullDisabled()}
        action={s.toggleFull}
      />
      <Button
        compact
        label="Whole file"
        icon="FileText"
        disabled={s.wholeDisabled()}
        action={s.wholeFile}
      />
    </View>
  );
}

// 冲突块按逐侧接受/忽略建模；手动编辑结果保存为 text 覆盖，避免侧按钮误覆盖。
export function MergeViewer(p: {
  w: Workbench;
  conflict: Conflict;
  source: MergeSource;
  close: () => void;
}) {
  const { w, conflict, source } = p;
  const path = conflict.file.path;
  const saved = w.mergeDrafts.get(path);
  const stale = signal(!!saved && (saved.text !== source.text || saved.stages !== conflict.stages));
  const draft = stale() ? undefined : saved;

  const picks = signal<(SidePicks | undefined)[]>(
    draft?.picks ?? source.blocks.map((block) => selectionSides(autoPick(block))),
  );
  const selections = computed(() => picks().map(sideSelection));
  const index = signal(
    draft?.index ??
      Math.max(
        0,
        selections().findIndex((v) => !v),
      ),
  );
  const spans = computed(() => resultRanges(source, selections()));
  const full = signal<string | undefined>(draft?.full);
  const fullSpans = signal<BlockSpan[]>(
    draft?.full !== undefined
      ? trackSpans(assemble(source, selections()), draft.full, initialSpans(source, selections()))
      : initialSpans(source, selections()),
  );
  // 受控 value 替换后 NSH 可能回发相同文本的 onChange，用 expectedText 区分手动编辑。
  const expectedText = signal<string | null>(null);
  function remember() {
    w.mergeDrafts.set(path, {
      text: source.text,
      stages: conflict.stages,
      index: index(),
      picks: picks(),
      full: full(),
    });
  }
  const confirm = signal(false);
  const review = signal(false);
  const list = signal(false);
  const complete = signal(full() !== undefined);
  const block = () => source.blocks[index()];
  const remaining = () => source.blocks.length - selections().filter(Boolean).length;
  const resolved = () => source.blocks.length - remaining();
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  const rebase = conflict.operation?.kind === "Rebase";
  const sources = signal<ConflictSources | null>(null);
  effect(() => {
    const operation = conflict.operation;
    if (!operation) return;
    let active = true;
    void w.read(
      "Conflict sources",
      (git) => loadConflictSources(git, operation, w.refs()),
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
    const title = left ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs";
    const info = sourceInfo(left);
    const sha = info?.sha ?? conflict.operation?.[left ? "head" : "target"];
    return title + (sha ? " · " + (info?.branch ? info.branch + " " : "") + sha.slice(0, 8) : "");
  }
  const otherConflict = () =>
    w.files().find((file) => file.source === "conflict" && file.path !== path);
  function move(delta: number) {
    if (!confirm() && !stale())
      jump(Math.min(source.blocks.length - 1, Math.max(0, index() + delta)));
  }
  shortcut("nextConflict", () => move(1));
  shortcut("previousConflict", () => move(-1));
  type Step = { i: number; before: SidePicks | undefined; after: SidePicks | undefined };
  const undo = signal<Step[]>([]),
    redo = signal<Step[]>([]),
    last = signal(-1);
  const locked = () => busy() || confirm() || full() !== undefined || stale();
  const fullLocked = () => busy() || confirm() || stale();
  function replay(forward: boolean) {
    const from = forward ? redo : undo,
      to = forward ? undo : redo;
    const step = from().at(-1);
    if (!step || locked()) return;
    from.set(from().slice(0, -1));
    to.set([...to(), step]);
    const next = picks().slice();
    next[step.i] = forward ? step.after : step.before;
    picks.set(next);
    last.set(step.i);
    jump(step.i);
  }
  let typedAt = 0;
  function choose(value?: SidePicks) {
    const i = index(),
      before = picks()[i];
    if (before === value || locked()) return;
    const typing = typeof value?.text === "string" && !value.automatic;
    const previous = undo().at(-1);
    const combine =
      typing &&
      previous?.i === i &&
      previous.after?.text === before?.text &&
      Date.now() - typedAt < 800;
    typedAt = typing ? Date.now() : 0;
    const step = { i, before: combine ? previous.before : before, after: value };
    undo.set([...(combine ? undo().slice(0, -1) : undo()).slice(-49), step]);
    redo.set([]);
    last.set(i);
    const next = picks().slice();
    next[i] = value;
    picks.set(next);
    // 自动跳转只针对显式选择，不打断手动编辑；关闭设置时留在当前块。
    if (settings().git.autoAdvance && !typing && value && sideSelection(value)) {
      let target = -1;
      for (let step = 1; step <= source.blocks.length; step++) {
        const candidate = (i + step) % source.blocks.length;
        if (!sideSelection(next[candidate])) {
          target = candidate;
          break;
        }
      }
      if (target >= 0) {
        jump(target);
        return;
      }
    }
    remember();
  }
  function pickSide(side: "left" | "right", state: "accept" | "ignore") {
    choose(chooseSide(picks()[index()], side, state));
  }
  function result() {
    if (complete()) return full() ?? assemble(source, selections());
    const selected = selections()[index()];
    return !selected && block().base !== undefined
      ? block().base
      : blockResult(source, index(), selected);
  }
  function fullText() {
    return full() ?? assemble(source, selections());
  }
  const finalText = () => full() ?? assemble(source, selections());
  const leftoverMarkers = () =>
    finalText()
      .split("\n")
      .some((line) =>
        ["<<<<<<<", "|||||||", "=======", ">>>>>>>"].some((prefix) => line.startsWith(prefix)),
      );
  const compare = signal(true);
  const prefs = w.diffOptions;
  const context = computed(() => {
    if (!complete() || !compare()) return;
    // 只对比冲突片段，保留工作区已自动合并和手工修改的共同上下文。
    const left = source.blocks.map(() => "Left" as const),
      right = source.blocks.map(() => "Right" as const);
    return {
      common: assemble(
        source,
        source.blocks.map(() => ({ text: "" })),
      ),
      left: assemble(source, left),
      right: assemble(source, right),
      starts: [resultRanges(source, left), resultRanges(source, right)],
    };
  });
  const anchors = computed(() => {
    const data = context();
    if (!data || full() !== undefined) return [];
    return [data.starts[0], spans(), data.starts[1]].map((rows) =>
      rows.flatMap((r) => [r.start.line, r.end.line]),
    );
  });
  const offsets = [signal(0), signal(0), signal(0)];
  const linked = mergeScroll(
    anchors,
    () => prefs().size + prefs().spacing,
    () => prefs().wrap,
    (i, y) => offsets[i].set(y),
  );
  let fullEditor: EditorRef | undefined;
  cleanup(() => {
    fullEditor = undefined;
  });
  function contextSide(left: boolean) {
    const i = left ? 0 : 2;
    return (
      <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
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
          ref={(node) => linked.attach(i, node)}
          onScroll={(e) => linked.scroll(i, e)}
          oldValue={left ? context()?.left : context()?.common}
          newValue={left ? context()?.common : context()?.right}
          language={path}
          layout="unified"
          expandAll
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
  function connector(side: number, mode: "block" | "full" | "plain") {
    const interactive = mode !== "plain";
    const active = () => picks()[index()];
    const buttonTop = () => {
      const step = prefs().size + prefs().spacing;
      if (mode === "full") {
        const span = fullSpans()[index()];
        if (!span) return 0;
        return Math.max(0, lineColumn(fullText(), span.start).line * step - offsets[1]());
      }
      const rows = anchors();
      if (!rows.length) return 0;
      const pane = side === 0 ? 0 : 2;
      return Math.max(0, rows[pane][index() * 2] * step - offsets[pane]());
    };
    return (
      <View
        class="shrink"
        style={{ width: interactive ? 24 : 12, marginTop: 32, backgroundColor: colors().canvas }}
      >
        <Canvas
          class="absolute inset-0"
          draw={(ctx, size) => {
            const rows = anchors(),
              step = prefs().size + prefs().spacing;
            if (!rows.length) return;
            const y = (pane: number, i: number) => rows[pane][i] * step - offsets[pane]();
            for (let i = 0; i < rows[1].length; i += 2) {
              const a = y(side, i),
                b = y(side + 1, i);
              const c = Math.max(a + 2, y(side, i + 1)),
                d = Math.max(b + 2, y(side + 1, i + 1));
              if (Math.max(c, d) < 0) continue;
              if (Math.min(a, b) > size.height) break;
              ctx.fillStyle = selections()[i / 2] ? colors().positive : colors().modified;
              ctx.globalAlpha = i / 2 === index() ? 0.55 : 0.24;
              ctx.beginPath();
              ctx.moveTo(0, a);
              ctx.lineTo(size.width, b);
              ctx.lineTo(size.width, d);
              ctx.lineTo(0, c);
              ctx.closePath();
              ctx.fill();
            }
          }}
        />
        <If when={interactive && !prefs().wrap}>
          <View
            class="absolute items-center gap-0.5"
            style={{ top: buttonTop(), left: 0, width: 24 }}
          >
            <If
              when={mode === "block"}
              else={
                <>
                  <Button
                    compact
                    tiny
                    icon={side === 0 ? "ArrowRight" : "ArrowLeft"}
                    label={side === 0 ? "Accept left in result" : "Accept right in result"}
                    disabled={fullLocked() || !fullSpans()[index()]?.reliable}
                    action={() => applyFullAction(index(), side === 0 ? "Left" : "Right")}
                  />
                  <Button
                    compact
                    tiny
                    icon={side === 0 ? "Plus" : "RotateCcwClock"}
                    label={side === 0 ? "Take both in result" : "Reset block in result"}
                    disabled={fullLocked() || !fullSpans()[index()]?.reliable}
                    action={() => applyFullAction(index(), side === 0 ? "Both" : undefined)}
                  />
                </>
              }
            >
              <>
                <Button
                  compact
                  tiny
                  icon={side === 0 ? "ArrowRight" : "ArrowLeft"}
                  label={side === 0 ? "Accept left block" : "Accept right block"}
                  primary={active()?.[side === 0 ? "left" : "right"] === "accept"}
                  disabled={locked()}
                  action={() => pickSide(side === 0 ? "left" : "right", "accept")}
                />
                <Button
                  compact
                  tiny
                  icon="X"
                  label={side === 0 ? "Ignore left block" : "Ignore right block"}
                  disabled={locked() || active()?.text !== undefined}
                  action={() => pickSide(side === 0 ? "left" : "right", "ignore")}
                />
              </>
            </If>
          </View>
        </If>
      </View>
    );
  }
  function FullComparison() {
    const timer = setTimeout(() => {
      if (full() !== undefined) jump(index());
      else linked.jump(index());
    }, 60);
    cleanup(() => {
      clearTimeout(timer);
      linked.clear();
      offsets.forEach((o) => o.set(0));
      fullEditor = undefined;
    });
    return (
      <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
        {contextSide(true)}
        {connector(0, "full")}
        {center(true)}
        {connector(1, "full")}
        {contextSide(false)}
      </View>
    );
  }
  function jump(i: number) {
    index.set(i);
    if (complete()) {
      const line = fullSpans()[i]
        ? lineColumn(fullText(), fullSpans()[i].start).line
        : spans()[i].start.line;
      if (compare() && !prefs().wrap && full() === undefined) linked.jump(i);
      else fullEditor?.scrollToLine(line);
    }
    remember();
  }
  function unresolved(backward = false) {
    for (let step = 1; step <= source.blocks.length; step++) {
      const i = (index() + (backward ? -step : step) + source.blocks.length) % source.blocks.length;
      if (!selections()[i]) {
        jump(i);
        return;
      }
    }
  }
  const canApply = () =>
    !busy() && !leftoverMarkers() && (remaining() === 0 || full() !== undefined);
  function apply() {
    if (!canApply() || w.preview().conflict !== conflict) return;
    const selected = selections();
    confirm.set(false);
    review.set(false);
    const text = full();
    void w.write("Apply result", async (git) => {
      await applyBlocks(git, conflict, selected, text);
      w.mergeDrafts.delete(path);
    });
  }
  function edit(value: string) {
    if (value === expectedText()) {
      expectedText.set(null);
      return;
    }
    expectedText.set(null);
    if (confirm() || busy() || stale() || value === result()) return;
    if (complete()) {
      // 手动修改全文后维护块范围；无法可靠定位的块仅停用块按钮，不重置全文。
      fullSpans.set(trackSpans(fullText(), value, fullSpans()));
      full.set(value);
      remember();
    } else choose({ left: "undecided", right: "undecided", text: value });
  }
  // 完整结果中的显式块替换：更新受控 value，NSH Editor 会将其记为一步可撤销编辑。
  function applyFullAction(i: number, selection: Selection) {
    const span = fullSpans()[i],
      beforePick = picks()[i];
    if (fullLocked() || !span?.reliable) return;
    const text = fullText(),
      b = source.blocks[i],
      replacement =
        selection !== undefined
          ? blockResult(source, i, selection)
          : (b.base ?? source.text.slice(b.start, b.end));
    const replaced = replaceBlock(text, i, replacement, fullSpans());
    expectedText.set(replaced.text);
    fullSpans.set(replaced.spans);
    full.set(replaced.text);
    // 逐块撤销栈同步记录该块之前的状态，供返回 Blocks 后使用。
    const nextPicks = picks().slice();
    nextPicks[i] = selectionSides(selection);
    picks.set(nextPicks);
    undo.set([...undo(), { i, before: beforePick, after: selectionSides(selection) }].slice(-50));
    redo.set([]);
    last.set(i);
    remember();
  }
  function enterFull() {
    full.set(assemble(source, selections()));
    fullSpans.set(initialSpans(source, selections()));
    complete.set(true);
    remember();
  }
  function leaveFull() {
    const text = fullText(),
      next = picks().slice();
    fullSpans().forEach((span, i) => {
      if (span.manual && span.reliable)
        next[i] = { left: "undecided", right: "undecided", text: text.slice(span.start, span.end) };
    });
    picks.set(next);
    full.set(undefined);
    fullSpans.set(initialSpans(source, selections()));
    complete.set(false);
    remember();
  }
  function side(left: boolean) {
    const choice = left ? "Left" : "Right";
    const state = picks()[index()]?.[left ? "left" : "right"];
    return (
      <MergeSide
        left={left}
        title={sourceLabel(left)}
        subject={sourceInfo(left)?.subject}
        sha={sourceInfo(left)?.sha}
        path={path}
        prefs={w.diffOptions()}
        text={left ? block().left : block().right}
        base={block().base}
        selected={state === "accept"}
        ignored={state === "ignore"}
        disabled={busy() || confirm() || picks()[index()]?.text !== undefined}
        take={() => choose({ left: left ? "accept" : "ignore", right: left ? "ignore" : "accept" })}
        ignore={() => pickSide(left ? "left" : "right", "ignore")}
      />
    );
  }
  function resolution() {
    const p = picks()[index()],
      value = sideSelection(p);
    if (!p) return block().base === undefined ? "Unresolved" : "Base";
    if (value === undefined) {
      if (p.left === "ignore" && p.right === "undecided") return "Left ignored · Right pending";
      if (p.right === "ignore" && p.left === "undecided") return "Right ignored · Left pending";
      if (p.left === "accept" && p.right === "undecided") return "Left accepted · Right pending";
      if (p.right === "accept" && p.left === "undecided") return "Right accepted · Left pending";
      return block().base === undefined ? "Unresolved" : "Base";
    }
    if (typeof value === "object") return value.automatic ? "Auto merged" : "Edited";
    return "Take " + value;
  }
  function marks() {
    const c = colors(),
      value = selections()[index()],
      text = result();
    if (!text) return [];
    if (complete()) {
      // 手动修改过的块标为 modified 色，未手动改动但已选择的块标为正色。
      return fullSpans().flatMap((span, i) => {
        if (!span.reliable || span.end <= span.start) return [];
        const start = lineColumn(text, span.start),
          end = lineColumn(text, span.end - 1);
        const color = span.manual ? c.modified : selections()[i] ? c.positive : c.modified;
        return [
          {
            range: { start, end: { line: end.line, column: end.column + 1 } },
            lineStyle: {
              backgroundColor: span.manual || !selections()[i] ? c.selected : c.addition,
            },
            gutter: { style: { backgroundColor: color } },
            overviewRuler: { style: { backgroundColor: color } },
          },
        ];
      });
    }
    const lines = text.split("\n"),
      last = lines.length - 1;
    return [
      {
        range: { start: { line: 0, column: 0 }, end: { line: last, column: lines[last].length } },
        lineStyle: {
          backgroundColor: !value
            ? c.selected
            : value === "Left" && block().base === undefined
              ? c.removal
              : c.addition,
        },
        gutter: { style: { backgroundColor: value ? c.positive : c.modified } },
      },
    ];
  }
  function center(whole: boolean) {
    const title = whole ? "Full result" : "Result";
    return (
      <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
        <View
          class="flex-row items-center px-2 gap-1"
          style={{ height: 32, backgroundColor: colors().sidebar }}
        >
          <Label text={t(title)} bold size="meta" grow />
          <If when={!whole}>
            <Button
              small
              label="Take Both"
              primary={picks()[index()]?.left === "accept" && picks()[index()]?.right === "accept"}
              disabled={busy() || picks()[index()]?.text !== undefined}
              action={() => choose({ left: "accept", right: "accept" })}
            />
            <Button
              compact
              small
              label="Reset block"
              icon="RotateCcwClock"
              disabled={!picks()[index()] || busy()}
              action={() => choose()}
            />
          </If>
        </View>
        <Editor
          class="flex-1"
          ref={(ref) => {
            if (whole) {
              fullEditor = ref;
              if (compare()) linked.attach(1, ref);
              else if (fullSpans()[index()])
                ref.scrollToLine(lineColumn(fullText(), fullSpans()[index()].start).line);
            }
          }}
          onScroll={(e) => {
            if (whole && compare()) linked.scroll(1, e);
          }}
          scrollBeyondLastLine={false}
          accessibilityLabel={title}
          activeLine={false}
          readOnly={busy() || confirm()}
          placeholder={t("Empty")}
          value={result()}
          onChange={(e) => edit(e.value)}
          decorations={marks()}
          language={path}
          softWrap={w.diffOptions().wrap}
          lineNumbers={w.diffOptions().numbers}
          highlighting={w.diffOptions().syntax}
          fontFamily={w.diffOptions().family}
          fontSize={w.diffOptions().size}
          lineHeight={w.diffOptions().size + w.diffOptions().spacing}
        />
      </View>
    );
  }
  function conflictList() {
    return (
      <>
        <View class="absolute inset-0" style={shade()} onPress={() => list.set(false)} />
        <View
          class="absolute self-center gap-2 shadow-lg shrink"
          style={{ ...surface("popover"), width: 360, maxHeight: "70%" }}
        >
          <Label bold text={t("Conflict list")} />
          <If when={sources()?.base}>
            {(base) => (
              <Label
                size="meta"
                tone="muted"
                text={
                  t("Common ancestor") +
                  " · " +
                  base().sha.slice(0, 8) +
                  (base().subject ? " · " + base().subject! : "")
                }
              />
            )}
          </If>
          <View class="flex-row items-center gap-2">
            <Label grow size="meta" tone="muted" text={t("Select a conflict block to jump to")} />
            <Button compact small label="Close" icon="X" action={() => list.set(false)} />
          </View>
          <View class="flex-row flex-wrap gap-1">
            <Each of={source.blocks.map((b, i) => ({ b, i }))}>
              {(item) => (
                <Button
                  small
                  label={"Block " + (item().i + 1)}
                  primary={item().i === index()}
                  tone={selections()[item().i] ? undefined : "negative"}
                  action={() => {
                    jump(item().i);
                    list.set(false);
                  }}
                />
              )}
            </Each>
          </View>
        </View>
      </>
    );
  }
  function reviewDialog() {
    const manual =
      full() !== undefined
        ? fullSpans().filter((span) => span.manual).length
        : selections().filter((s) => typeof s === "object" && !s.automatic).length;
    const auto = selections().filter((s) => typeof s === "object" && s.automatic).length;
    return (
      <>
        <View class="absolute inset-0" style={shade()} onPress={() => review.set(false)} />
        <View
          testID="merge-review"
          class="absolute self-center gap-3 shadow-lg shrink"
          style={{ ...surface(), width: 720, maxHeight: "82%" }}
        >
          <Label bold size="title" text={t("Review final result")} />
          <Label
            size="meta"
            tone={leftoverMarkers() ? "negative" : "muted"}
            text={
              `${t("Unresolved")}: ${remaining()} · ` +
              `${t("Manual edits")}: ${manual} · ` +
              `${t("Auto merged")}: ${auto}` +
              (leftoverMarkers() ? " · " + t("Conflict markers remain") : "")
            }
          />
          <DiffView
            class="flex-1"
            accessibilityLabel="Final result diff"
            oldValue={source.text}
            newValue={finalText()}
            language={path}
            layout="unified"
            expandAll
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
          <View class="flex-row items-center justify-end gap-2">
            <Button dialog label="Cancel" action={() => review.set(false)} />
            <Button dialog primary label="Confirm result" disabled={!canApply()} action={apply} />
          </View>
        </View>
      </>
    );
  }
  const headerState: MergeHeader = {
    index: () => index(),
    total: () => source.blocks.length,
    line: () => block()?.line ?? 0,
    remaining: () => remaining(),
    resolved: () => resolved(),
    canPrevious: () => !busy() && !confirm() && index() > 0,
    canNext: () => !busy() && !confirm() && index() < source.blocks.length - 1,
    canUndo: () => !locked() && !!undo().length,
    canRedo: () => !locked() && !!redo().length,
    canLocate: () => !locked() && last() >= 0,
    showUnresolvedNav: () => remaining() > 0 && source.blocks.length > 1,
    base: () => sources()?.base,
    complete: () => complete(),
    compare: () => compare(),
    toggleFullDisabled: () =>
      confirm() || (complete() && fullSpans().some((span) => span.manual && !span.reliable)),
    wholeDisabled: () => confirm(),
    previous: () => move(-1),
    next: () => move(1),
    openList: () => list.set(!list()),
    undo: () => replay(false),
    redo: () => replay(true),
    locate: () => jump(last()),
    scan: (backward) => unresolved(backward),
    toggleCompare: () => compare.set(!compare()),
    toggleFull: () => (complete() ? leaveFull() : enterFull()),
    wholeFile: () => p.close(),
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
    if (stale()) {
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
              stale.set(false);
            }}
          />
          <Button label="Whole file" action={p.close} />
        </View>
      }
    >
      <View class="flex-1 gap-1">
        <If
          when={complete()}
          else={
            <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
              {side(true)}
              {connector(0, "block")}
              {center(false)}
              {connector(1, "block")}
              {side(false)}
            </View>
          }
        >
          <If when={compare()} else={center(true)}>
            <FullComparison />
          </If>
        </If>
        <View
          class="flex-row items-center p-1"
          style={{ gap: confirm() ? 8 : 4, backgroundColor: colors().toolbar }}
        >
          <If
            when={confirm()}
            else={
              <>
                <If when={!complete()}>
                  <Label
                    text={t(resolution())}
                    size="meta"
                    bold
                    tone={selections()[index()] ? "positive" : "modified"}
                  />
                  <If when={!selections()[index()] && !!autoPick(block()) && !busy()}>
                    <Button
                      small
                      label="Auto merge"
                      disabled={!!selections()[index()]}
                      action={() => choose(selectionSides(autoPick(block())))}
                    />
                  </If>
                  <If
                    when={selections().filter((s) => typeof s === "object" && s.automatic).length}
                  >
                    {(count) => (
                      <Label size="meta" tone="muted" text={count() + " " + t("Auto merged")} />
                    )}
                  </If>
                </If>
                <If when={complete()}>
                  <>
                    <Button
                      small
                      label="Take Left"
                      disabled={fullLocked() || !fullSpans()[index()]?.reliable}
                      action={() => applyFullAction(index(), "Left")}
                    />
                    <Button
                      small
                      label="Take Right"
                      disabled={fullLocked() || !fullSpans()[index()]?.reliable}
                      action={() => applyFullAction(index(), "Right")}
                    />
                    <Button
                      small
                      label="Take Both"
                      disabled={fullLocked() || !fullSpans()[index()]?.reliable}
                      action={() => applyFullAction(index(), "Both")}
                    />
                    <Button
                      small
                      label="Reset block"
                      disabled={fullLocked() || !fullSpans()[index()]?.reliable}
                      action={() => applyFullAction(index(), undefined)}
                    />
                    <If when={full() !== undefined}>
                      <Button
                        label="Reset full edits"
                        action={() => {
                          full.set(undefined);
                          fullSpans.set(initialSpans(source, selections()));
                          remember();
                        }}
                      />
                    </If>
                  </>
                </If>
                <If when={remaining() === 0 && source.blocks.length > 0}>
                  <Label text={t("All conflicts resolved")} size="meta" tone="positive" />
                </If>
                <View class="flex-1" />
                <If when={remaining() === 0 && otherConflict()}>
                  <Button
                    label="Next conflict file"
                    action={() => {
                      const next = otherConflict();
                      if (next) w.showFile(next);
                    }}
                  />
                </If>
                <Button
                  label="Apply result"
                  disabled={!canApply()}
                  action={() => {
                    if (!complete()) enterFull();
                    confirm.set(true);
                  }}
                />
              </>
            }
          >
            <Label grow text={"Replace and stage " + conflict.file.path + "?"} tone="negative" />
            <Button
              label="Review diff"
              action={() => review.set(true)}
              disabled={leftoverMarkers()}
            />
            <Button label="Cancel" action={() => confirm.set(false)} />
            <Button primary label="Confirm result" disabled={!canApply()} action={apply} />
          </If>
        </View>
      </View>
      <If when={!!list()}>{conflictList()}</If>
      <If when={review()}>{reviewDialog()}</If>
    </If>
  );
}
