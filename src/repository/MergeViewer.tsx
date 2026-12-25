import { diffStyles } from "../ui/diff/display";
import { mergeScroll } from "../ui/diff/mergeScroll";
import { WrapButton } from "../ui/diff/WrapButton";
import { saveCodeStyle } from "../settings/code";
import { shortcut } from "../settings/shortcuts";
import { chinese, t } from "../settings/i18n";
import { settings } from "../settings/store";
import { cleanup, computed, effect, signal, View } from "nsh";
import { DiffView, Editor, type EditorRef } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { shade, surface } from "../ui/Dialog";
import { CopyButton } from "../ui/Copy";
import { applyBlocks, resolveFile, type Choice, type Conflict } from "../git/conflicts";
import { loadConflictSources, type ConflictSources } from "../git/conflictSources";
import {
  assemble,
  blockResult,
  autoPick,
  chooseSide,
  selectionSides,
  sideSelection,
  type MergeSource,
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

// 冲突工具栏与 Viewer 标题栏同排显示；交互图标和 DiffToolbar 保持一致。
export type MergeHeader = {
  index: () => number;
  total: () => number;
  canPrevious: () => boolean;
  canNext: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  compare: () => boolean;
  previous: () => void;
  next: () => void;
  undo: () => void;
  redo: () => void;
  toggleCompare: () => void;
  wrap: () => boolean;
  toggleWrap: () => void;
};
export const mergeHeader = signal<MergeHeader | null>(null);

export function MergeHeaderTools(p: { state: MergeHeader }) {
  const s = p.state;
  return (
    <View class="flex-row items-center gap-0.5">
      <Button
        compact
        label="Previous conflict"
        icon="ArrowUp"
        disabled={!s.canPrevious()}
        action={s.previous}
      />
      <Button
        compact
        label="Next conflict"
        icon="ArrowDown"
        disabled={!s.canNext()}
        action={s.next}
      />
      <Label text={s.index() + 1 + " / " + s.total()} mono size="small" tone="muted" />
      <Button compact icon="Undo2" label="Undo block" disabled={!s.canUndo()} action={s.undo} />
      <Button compact icon="Redo2" label="Redo block" disabled={!s.canRedo()} action={s.redo} />
      <Button
        compact
        icon={s.compare() ? "Columns3" : "Rows2"}
        label={s.compare() ? "Focus result" : "Compare all panes"}
        action={s.toggleCompare}
      />
      <WrapButton wrap={s.wrap()} toggle={s.toggleWrap} />
    </View>
  );
}

// 冲突文件始终以整文件三栏对比呈现：中栏可编辑全文，左右分隔区为每个未决块提供原位箭头和忽略。
export function MergeViewer(p: { w: Workbench; conflict: Conflict; source: MergeSource }) {
  const { w, conflict, source } = p;
  const path = conflict.file.path;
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
  const review = signal(false);
  const fileChoice = signal<Choice | null>(null);
  const compare = signal(true);
  const prefs = w.diffOptions;
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  const locked = () => busy() || confirm() || stale() || fileChoice() !== null;

  const markerPrefixes = ["<<<<<<<", "|||||||", "=======", ">>>>>>>"];
  function hasMarkers(text: string) {
    return text
      .split("\n")
      .some((line) => markerPrefixes.some((prefix) => line.startsWith(prefix)));
  }
  function resolvedAfter(i: number, list: (SidePicks | undefined)[], spans: BlockSpan[]) {
    if (sideSelection(list[i]) !== undefined) return true;
    const span = spans[i];
    return (
      !!span && span.manual && span.reliable && !hasMarkers(full().slice(span.start, span.end))
    );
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
  const resolved = () => source.blocks.filter((_, i) => resolvedAt(i)).length;
  const remaining = () => source.blocks.length - resolved();
  const leftoverMarkers = () => hasMarkers(full());

  function remember() {
    w.mergeDrafts.set(path, {
      text: source.text,
      stages: conflict.stages,
      index: index(),
      picks: picks(),
      full: full(),
      spans: fullSpans(),
    });
  }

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

  let fullEditor: EditorRef | undefined;
  const offsets = [signal(0), signal(0), signal(0)];
  const linked = mergeScroll(
    () => [],
    () => prefs().size + prefs().spacing,
    () => prefs().wrap,
    (i, y) => offsets[i].set(y),
  );
  function jump(i: number) {
    const next = Math.max(0, Math.min(source.blocks.length - 1, i));
    index.set(next);
    const span = fullSpans()[next];
    if (span) fullEditor?.scrollToLine(lineColumn(full(), span.start).line);
    remember();
    if (prefs().wrap) scheduleWrappedTops();
  }
  function move(delta: number) {
    if (!locked()) jump(index() + delta);
  }
  shortcut("nextConflict", () => move(1));
  shortcut("previousConflict", () => move(-1));

  // 完整结果中每个冲突块的位置在软换行时通过原生 rangeBounds 取得，换行关闭时按行高计算。
  const wrappedTops = signal<Record<number, number> | null>(null);
  let topTimer: ReturnType<typeof setTimeout> | undefined;
  let topSerial = 0;
  function scheduleWrappedTops() {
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
      text = full(),
      jobs: {
        i: number;
        range: { start: { line: number; column: number }; end: { line: number; column: number } };
      }[] = [];
    source.blocks.forEach((_, i) => {
      if (resolvedAt(i) || !spans[i]?.reliable) return;
      const position = lineColumn(text, spans[i].start);
      jobs.push({ i, range: { start: position, end: position } });
    });
    try {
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
  function blockTop(i: number): number | null {
    const span = fullSpans()[i];
    if (!span?.reliable) return null;
    if (prefs().wrap) return wrappedTops()?.[i] ?? null;
    const step = prefs().size + prefs().spacing;
    return Math.max(0, lineColumn(full(), span.start).line * step - offsets[1]());
  }
  effect(() => {
    prefs().wrap;
    fullSpans();
    picks();
    scheduleWrappedTops();
  });
  cleanup(() => {
    if (topTimer !== undefined) clearTimeout(topTimer);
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
    if (!span?.reliable) return;
    const before = picks()[i],
      selection = sideSelection(pick),
      block = source.blocks[i];
    const replacement =
      selection === undefined
        ? (block.base ?? source.text.slice(block.start, block.end))
        : blockResult(source, i, selection);
    const replaced = replaceBlock(full(), i, replacement, fullSpans());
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
          jump(target);
          return;
        }
      }
    }
    remember();
    if (prefs().wrap) scheduleWrappedTops();
  }
  function takeBlock(i: number, left: boolean) {
    blockPick(i, left ? { left: "accept", right: "ignore" } : { left: "ignore", right: "accept" });
  }
  function ignoreSide(i: number, left: boolean) {
    blockPick(i, chooseSide(picks()[i], left ? "left" : "right", "ignore"));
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
    fullSpans.set(trackSpans(full(), value, fullSpans()));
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
          oldValue={left ? leftText : commonText}
          newValue={left ? commonText : rightText}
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
  function connector(left: boolean) {
    return (
      <View
        class="shrink relative overflow-hidden"
        style={{ width: 24, marginTop: 32, backgroundColor: colors().canvas }}
      >
        <Each of={source.blocks.map((_, i) => i)}>
          {(i) => {
            const id = i();
            const visible = () =>
              !resolvedAt(id) && !!fullSpans()[id]?.reliable && blockTop(id) !== null;
            const top = () => blockTop(id) ?? 0;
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
                    primary={state() === "accept"}
                    action={() => takeBlock(id, left)}
                  />
                  <Button
                    compact
                    tiny
                    icon="X"
                    label={left ? "Ignore left block" : "Ignore right block"}
                    tone={state() === "ignore" ? "negative" : undefined}
                    action={() => ignoreSide(id, left)}
                  />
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
      const start = lineColumn(text, span.start),
        end = lineColumn(text, span.end - 1),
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
  function center() {
    return (
      <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
        <View
          class="flex-row items-center px-2"
          style={{ height: 32, backgroundColor: colors().sidebar }}
        >
          <Label text={t("Result")} bold size="meta" grow />
        </View>
        <Editor
          class="flex-1"
          ref={(ref) => {
            fullEditor = ref;
            if (compare()) linked.attach(1, ref);
            else offsets[1].set(0);
            const span = fullSpans()[index()];
            if (span) ref.scrollToLine(lineColumn(full(), span.start).line);
          }}
          onScroll={(e) => {
            if (compare()) linked.scroll(1, e);
            else offsets[1].set(Math.max(0, e.offset.y));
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
  function reviewDialog() {
    const manual = fullSpans().filter((span) => span.manual).length;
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
            newValue={full()}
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
  const canApply = () => !busy() && !stale() && !leftoverMarkers();
  function apply() {
    if (!canApply() || w.preview().conflict !== conflict) return;
    const selected = selections(),
      text = full();
    confirm.set(false);
    review.set(false);
    void w.write("Apply result", async (git) => {
      await applyBlocks(git, conflict, selected, text);
      w.mergeDrafts.delete(path);
    });
  }
  const canAcceptFile = () =>
    !!conflict.operation && !busy() && !stale() && !confirm() && fileChoice() === null;
  function nextConflict() {
    const list = w.files().filter((f) => f.source === "conflict");
    const at = list.findIndex((f) => f.path === path);
    if (at < 0) return list.find((f) => f.path !== path) ?? null;
    return (
      list.slice(at + 1).find((f) => f.path !== path) ?? list.find((f) => f.path !== path) ?? null
    );
  }
  function startAccept(left: boolean) {
    if (!canAcceptFile()) return;
    fileChoice.set(left ? "Accept Yours" : "Accept Theirs");
  }
  function confirmAccept() {
    const action = fileChoice();
    if (!action || busy() || stale() || w.preview().conflict !== conflict) return;
    fileChoice.set(null);
    const target = nextConflict();
    let done = false;
    void w
      .write(action, async (git) => {
        await resolveFile(git, conflict, action);
        w.mergeDrafts.delete(path);
        done = true;
      })
      .then(() => {
        if (!done || !target) return;
        const fresh = w.files().find((f) => f.source === "conflict" && f.path === target.path);
        if (fresh) w.showFile(fresh);
      });
  }
  function fileAcceptMessage(action: Choice) {
    const version = action === "Accept Yours" ? conflict.ours : conflict.theirs;
    return (version ? "Overwrite local edits and stage " : "Delete and stage removal of ") + path;
  }
  function toolbar() {
    return (
      <>
        <Label
          grow
          size="meta"
          tone={remaining() ? "modified" : "positive"}
          text={
            remaining()
              ? chinese()
                ? `${remaining()} 处未解决`
                : `${remaining()} unresolved`
              : t("All conflicts resolved")
          }
        />
        <If when={conflict.operation}>
          <Button
            small
            label="Accept left file"
            disabled={!canAcceptFile()}
            action={() => startAccept(true)}
          />
          <Button
            small
            label="Accept right file"
            disabled={!canAcceptFile()}
            action={() => startAccept(false)}
          />
        </If>
        <Button label="Apply result" disabled={!canApply()} action={() => confirm.set(true)} />
      </>
    );
  }
  function applyConfirmBar() {
    return (
      <>
        <Label grow text={"Replace and stage " + path + "?"} tone="negative" />
        <Button label="Review diff" action={() => review.set(true)} disabled={leftoverMarkers()} />
        <Button label="Cancel" action={() => confirm.set(false)} />
        <Button primary label="Confirm result" disabled={!canApply()} action={apply} />
      </>
    );
  }
  function fileConfirmBar(action: Choice) {
    return (
      <>
        <Label grow text={fileAcceptMessage(action)} tone="negative" />
        <Button label="Cancel" action={() => fileChoice.set(null)} />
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
    index: () => index(),
    total: () => source.blocks.length,
    canPrevious: () => !locked() && index() > 0,
    canNext: () => !locked() && index() < source.blocks.length - 1,
    canUndo,
    canRedo,
    compare: () => compare(),
    previous: () => move(-1),
    next: () => move(1),
    undo: () => replay(false),
    redo: () => replay(true),
    toggleCompare: () => compare.set(!compare()),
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
        </View>
      }
    >
      <View class="flex-1 gap-1">
        <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
          <If when={compare()}>{contextSide(true)}</If>
          {connector(true)}
          {center()}
          {connector(false)}
          <If when={compare()}>{contextSide(false)}</If>
        </View>
        <View class="flex-row items-center p-1 gap-2" style={{ backgroundColor: colors().toolbar }}>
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
        </View>
      </View>
      <If when={review()}>{reviewDialog()}</If>
    </If>
  );
}
