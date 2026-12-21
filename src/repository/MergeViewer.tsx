import { diffStyles } from "../ui/diff/display";
import { mergeScroll } from "../ui/diff/mergeScroll";
import { MergeSide } from "../ui/diff/MergeSide";
import { shortcut } from "../settings/shortcuts";
import { chinese, t } from "../settings/i18n";
import { Canvas, cleanup, computed, signal, View } from "nsh";
import { DiffView, Editor, type EditorRef } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { applyBlocks, type Conflict } from "../git/conflicts";
import {
  assemble,
  blockResult,
  resultRanges,
  autoPick,
  type MergeSource,
  type Selection,
} from "../git/mergeBlocks";
import type { Workbench } from "./workbench";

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

  const picks = signal<Selection[]>(draft?.picks ?? source.blocks.map(autoPick));
  const index = signal(
    draft?.index ??
      Math.max(
        0,
        picks().findIndex((v) => !v),
      ),
  );
  const spans = computed(() => resultRanges(source, picks()));
  const full = signal<string | undefined>(draft?.full);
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
  const complete = signal(full() !== undefined);
  const block = () => source.blocks[index()];
  const remaining = () => source.blocks.length - picks().filter(Boolean).length;
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  const rebase = conflict.operation?.kind === "Rebase";
  function move(delta: number) {
    if (!confirm() && full() === undefined && !stale())
      jump(Math.min(source.blocks.length - 1, Math.max(0, index() + delta)));
  }
  shortcut("nextConflict", () => move(1));
  shortcut("previousConflict", () => move(-1));
  type Step = { i: number; before: Selection; after: Selection };
  const undo = signal<Step[]>([]),
    redo = signal<Step[]>([]),
    last = signal(-1);
  const locked = () => busy() || confirm() || full() !== undefined || stale();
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
  function choose(value?: Selection) {
    const i = index(),
      before = picks()[i];
    if (before === value || locked()) return;
    const typing = typeof value === "object" && !value.automatic;
    const previous = undo().at(-1);
    const combine =
      typing && previous?.i === i && previous.after === before && Date.now() - typedAt < 800;
    typedAt = typing ? Date.now() : 0;
    const step = { i, before: combine ? previous.before : before, after: value };
    undo.set([...(combine ? undo().slice(0, -1) : undo()).slice(-49), step]);
    redo.set([]);
    last.set(i);
    const next = picks().slice();
    next[index()] = value;
    picks.set(next);
    remember();
  }
  function result() {
    if (complete()) return full() ?? assemble(source, picks());
    const selected = picks()[index()];
    return !selected && block().base !== undefined
      ? block().base
      : blockResult(source, index(), selected);
  }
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
    const label = left ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs";
    return (
      <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
        <View class="justify-center px-2" style={{ height: 32, backgroundColor: colors().sidebar }}>
          <Label bold size="meta" text={t(label)} />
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
  function connector(side: number) {
    return (
      <If when={!prefs().wrap && full() === undefined}>
        <Canvas
          style={{ width: 12, marginTop: 32, backgroundColor: colors().canvas }}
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
              ctx.fillStyle = picks()[i / 2] ? colors().positive : colors().modified;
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
      </If>
    );
  }
  function FullComparison() {
    const timer = setTimeout(() => linked.jump(index()), 60);
    cleanup(() => {
      clearTimeout(timer);
      linked.clear();
      offsets.forEach((o) => o.set(0));
      fullEditor = undefined;
    });
    return (
      <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
        {contextSide(true)}
        {connector(0)}
        {center(true)}
        {connector(1)}
        {contextSide(false)}
      </View>
    );
  }
  function jump(i: number) {
    index.set(i);
    if (complete()) {
      if (compare() && !prefs().wrap) linked.jump(i);
      else fullEditor?.scrollToLine(spans()[i].start.line);
    }
    remember();
  }
  function unresolved() {
    for (let step = 1; step <= source.blocks.length; step++) {
      const i = (index() + step) % source.blocks.length;
      if (!picks()[i]) {
        jump(i);
        return;
      }
    }
  }
  function apply() {
    if (remaining() || busy() || w.preview().conflict !== conflict) return;
    const selected = picks();
    confirm.set(false);
    const text = full();
    void w.write("Apply result", async (git) => {
      await applyBlocks(git, conflict, selected, text);
      w.mergeDrafts.delete(path);
    });
  }
  function edit(value: string) {
    if (confirm() || busy() || stale() || value === result()) return;
    if (complete()) {
      if (remaining()) return;
      full.set(value);
      remember();
    } else choose({ text: value });
  }
  function side(left: boolean) {
    const choice = left ? "Left" : "Right";
    return (
      <MergeSide
        left={left}
        title={left ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs"}
        path={path}
        prefs={w.diffOptions()}
        text={left ? block().left : block().right}
        base={block().base}
        selected={picks()[index()] === choice}
        disabled={busy() || confirm()}
        take={() => choose(choice)}
      />
    );
  }
  function resolution() {
    const value = picks()[index()];
    if (!value) return block().base === undefined ? "Unresolved" : "Base";
    if (typeof value === "object") return value.automatic ? "Auto merged" : "Edited";
    return "Take " + value;
  }
  function marks() {
    const c = colors(),
      value = picks()[index()],
      text = result();
    if (!text || full() !== undefined) return [];
    if (complete())
      return spans().flatMap(({ start, end, empty }, i) => {
        if (empty) return [];
        const color = picks()[i] ? c.positive : c.modified;
        return [
          {
            range: { start, end },
            lineStyle: { backgroundColor: picks()[i] ? c.addition : c.selected },
            gutter: { style: { backgroundColor: color } },
            overviewRuler: { style: { backgroundColor: color } },
          },
        ];
      });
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
              primary={picks()[index()] === "Both"}
              action={() => choose("Both")}
              disabled={busy()}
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
              else if (full() === undefined) ref.scrollToLine(spans()[index()].start.line);
            }
          }}
          onScroll={(e) => {
            if (whole && compare()) linked.scroll(1, e);
          }}
          scrollBeyondLastLine={false}
          accessibilityLabel={title}
          activeLine={false}
          readOnly={busy() || confirm() || (complete() && !!remaining())}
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
        <View class="flex-row items-center px-2 gap-1">
          <Button
            compact
            label="Previous conflict"
            icon="ArrowUp"
            disabled={busy() || confirm() || full() !== undefined || index() === 0}
            action={() => move(-1)}
          />
          <Label
            text={index() + 1 + " / " + source.blocks.length + " · L" + block().line}
            mono
            size="meta"
          />
          <Button
            compact
            label="Next conflict"
            icon="ArrowDown"
            disabled={
              busy() || confirm() || full() !== undefined || index() === source.blocks.length - 1
            }
            action={() => move(1)}
          />
          <Button
            compact
            icon="RotateCcwClock"
            label="Undo block"
            disabled={locked() || !undo().length}
            action={() => replay(false)}
          />
          <Button
            compact
            icon="RefreshCw"
            label="Redo block"
            disabled={locked() || !redo().length}
            action={() => replay(true)}
          />
          <Button
            compact
            icon="Locate"
            label="Last changed block"
            disabled={locked() || last() < 0}
            action={() => jump(last())}
          />
          <If when={remaining() > 0 && source.blocks.length > 1}>
            <Button compact small label="Next unresolved" icon="ChevronRight" action={unresolved} />
          </If>
          <Label
            grow
            text={remaining() + (chinese() ? " 个未解决" : " unresolved")}
            tone={remaining() ? "modified" : "accent"}
          />
          <If when={complete()}>
            <Button
              compact
              icon={compare() ? "Maximize2" : "Columns2"}
              label={compare() ? "Focus result" : "Compare all panes"}
              action={() => compare.set(!compare())}
            />
          </If>
          <Button
            label={complete() ? "Blocks" : "Full result"}
            disabled={confirm() || full() !== undefined}
            action={() => complete.set(!complete())}
          />
          <Button label="Whole file" disabled={confirm()} action={p.close} />
        </View>
        <If
          when={complete()}
          else={
            <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
              {side(true)}
              {center(false)}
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
                    tone={picks()[index()] ? "positive" : "modified"}
                  />
                  <If when={!picks()[index()] && !!autoPick(block()) && !busy()}>
                    <Button
                      small
                      label="Auto merge"
                      disabled={!!picks()[index()]}
                      action={() => choose(autoPick(block()))}
                    />
                  </If>
                </If>
                <If when={complete() && full() !== undefined}>
                  <Button
                    label="Reset full edits"
                    action={() => {
                      full.set(undefined);
                      remember();
                    }}
                  />
                </If>
                <View class="flex-1" />
                <Button
                  label="Apply result"
                  disabled={busy() || !!remaining()}
                  action={() => {
                    complete.set(true);
                    confirm.set(true);
                  }}
                />
              </>
            }
          >
            <Label grow text={"Replace and stage " + conflict.file.path + "?"} tone="negative" />
            <Button label="Cancel" action={() => confirm.set(false)} />
            <Button primary label="Confirm result" disabled={busy()} action={apply} />
          </If>
        </View>
      </View>
    </If>
  );
}
