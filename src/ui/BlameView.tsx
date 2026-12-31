import { HoverCard, Popover, Button as Trigger } from "nsh-ui";
import { Selectable, CopyButton } from "./Copy";
import { formatDate } from "../settings/format";
import { editorSearch } from "./EditorSearch";
import { settingsOpen } from "../settings/shortcuts";
import { fieldStyle } from "./Controls";
import { Input } from "nsh/base";
import { Scroll, cleanup, effect, keymap, colorScheme, List, signal, Text, View } from "nsh";
import { Editor, type EditorRef } from "nsh/base";
import type { ListRef } from "nsh/types";
import {
  blameLineCount,
  blamePosition,
  blamePageStart,
  pageSize,
  startsBlameGroup,
  type LineChange,
  type Line,
} from "../git/blame";
import type { Preferences } from "./diff/preferences";
import { shortSha } from "../git/parse";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";
import { blameLabel } from "./files/blameLabel";
import { t } from "../settings/i18n";
import { Button, Hint, Label } from "./Controls";
export function BlameView(p: {
  changes?: (line: Line, done: (data: LineChange | string) => void) => () => void;
  initial?: number;
  back?: () => void;
  follow?: (from: number, previous: { sha: string; path: string }, line: number) => void;
  shortcuts?: boolean;
  cursor?: { line: number; text: string };
  sha: string;
  path: string;
  close: () => void;
  prefs: () => Preferences;
  open: (line: Line) => void;
  fileError?: string;
  lineError?: string;
  readFile: (done: (result: { text?: string; message?: string }) => void) => void;
  cancelLines: () => void;
  readLines: (
    pages: number[],
    done: (result: { start: number; lines: Line[] }[]) => void,
  ) => Promise<unknown>;
}) {
  const showChange = signal(false);
  const change = signal<LineChange | string>("");
  const source = signal<string | null>(null);
  const message = signal("");
  const rows = signal(new Map<number, Line>());
  const count = signal(0);
  const selected = signal(1);
  effect(() => {
    const line = rows().get(selected());
    if (!showChange() || !line) return;
    change.set("");
    if (p.changes) return p.changes(line, change.set);
    change.set({ lines: ["-// Previous value", "+" + line.text] });
  });

  const find = editorSearch(() => true, true);
  const lineInput = signal("");
  const valid = () =>
    Number.isInteger(Number(lineInput())) &&
    Number(lineInput()) > 0 &&
    Number(lineInput()) <= count();
  function go() {
    if (!valid()) return;
    jump(Number(lineInput()));
    lineInput.set("");
    editor?.focus();
  }
  effect(() => {
    if (!settingsOpen() && showChange())
      return keymap.bind("escape", () => showChange.set(false), {
        when: "always",
        overFocused: true,
      });
    if (!settingsOpen() && p.shortcuts && find.visible() && !find.composing())
      return keymap.bind("escape", find.close, { when: "always", overFocused: true });
  });
  effect(() => {
    if (count() && !settingsOpen() && p.shortcuts) return keymap.bind("mod+f", find.open);
  });
  const firstVisible = signal(1);
  const lastVisible = signal(1);
  const authorWidths = signal(new Map<string, number>());
  const viewportWidth = signal(0);
  const loaded = new Set<number>();
  const prefs = p.prefs;
  const height = () => prefs().size + prefs().spacing;
  const railWidth = () => {
    const widths = authorWidths(),
      lines = rows();
    let width = 0;
    for (let n = firstVisible(); n <= Math.min(count(), lastVisible()); n++)
      width = Math.max(width, widths.get(lines.get(n)?.author ?? "") ?? 0);
    return Math.min(90 + width, viewportWidth() ? viewportWidth() * 0.42 : 240);
  };
  const numbers = () => Array.from({ length: count() }, (_, i) => i + 1);
  let editor: EditorRef | undefined, rail: ListRef | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined,
    generation = 0;
  let codeX = 0,
    codeY = 0,
    railY = 0,
    codeTarget: number | undefined,
    railTarget: number | undefined;
  let pending = "";

  function open(line: Line) {
    p.open(line);
  }
  function details(line: Line) {
    return blameLabel(line, p.path);
  }
  function loadPages(first: number, last: number) {
    const pages: number[] = [];
    for (let n = blamePageStart(first); n <= last && n <= count(); n += pageSize)
      if (!loaded.has(n)) pages.push(n);
    const key = pages.join(",");
    if (key === pending) return;
    p.cancelLines();
    pending = key;
    if (!pages.length) return;
    void p
      .readLines(pages, (result) => {
        const next = new Map(rows());
        for (const page of result) {
          loaded.add(page.start);
          for (const line of page.lines) next.set(line.number, line);
        }
        rows.set(next);
      })
      .finally(() => {
        if (pending === key) pending = "";
      });
  }
  function schedule() {
    if (timer !== undefined) clearTimeout(timer);
    const current = ++generation;
    timer = setTimeout(async () => {
      timer = undefined;
      if (!editor) return;
      const range = await editor.visibleRange().catch(() => undefined);
      if (!range || current !== generation) return;
      const first = range.start.line + 1,
        last = range.end.line + 1;
      firstVisible.set(first);
      lastVisible.set(last);
      loadPages(Math.max(1, first - 40), Math.min(count(), last + 40));
    }, 120);
  }
  // 两栏使用相同行高。忽略程序定位产生的回调，避免互相驱动滚动。
  function scrollCode({ x, y }: { x: number; y: number }) {
    codeX = x;
    codeY = y;
    if (codeTarget !== undefined && Math.abs(y - codeTarget) < 1) {
      codeTarget = undefined;
    } else if (Math.abs(railY - y) >= 1) {
      railTarget = y;
      rail?.scrollToOffset({ offset: y, animated: false });
    }
    schedule();
  }
  function scrollRail(y: number) {
    railY = y;
    if (railTarget !== undefined && Math.abs(y - railTarget) < 1) {
      railTarget = undefined;
    } else if (Math.abs(codeY - y) >= 1) {
      codeTarget = y;
      editor?.setScrollOffset({ x: codeX, y });
    }
  }
  function measureAuthor(author: string, width: number) {
    const previous = authorWidths();
    if (previous.get(author) === width) return;
    const next = new Map(previous);
    next.set(author, width);
    authorWidths.set(next);
  }
  function color(sha: string) {
    // 提交色仅用于细条，按 SHA 稳定映射，并适配明暗主题。
    const c = colors();
    const palette =
      colorScheme() === "dark"
        ? [c.accent, c.positive, c.negative, "#C19CE8", "#69C5C7", "#E397A5"]
        : [c.accent, c.positive, c.negative, "#8052A8", "#267B80", "#A34F69"];
    return palette[parseInt(sha.slice(0, 8), 16) % palette.length] ?? c.muted;
  }
  function retry() {
    pending = "";
    schedule();
  }
  cleanup(() => {
    generation++;
    if (timer !== undefined) clearTimeout(timer);
  });
  function jump(number: number) {
    if (!editor || !count()) return;
    const point = { line: number - 1, column: 0 };
    editor.setSelections([{ anchor: point, head: point }]);
    editor.scrollToLine(point.line);
    selected.set(number);
    schedule();
  }
  let initial = 1;
  function loadFile() {
    p.readFile((result) => {
      if (result.text === undefined || result.text.includes("\uFFFD")) {
        message.set(result.message ?? "Non-UTF-8 content · preview unavailable");
        return;
      }
      const n = blameLineCount(result.text);
      count.set(n);
      initial = p.cursor
        ? blamePosition(result.text, p.cursor)
        : Math.max(1, Math.min(n, p.initial ?? 1));
      source.set(result.text);
      if (n) loadPages(initial, initial);
      schedule();
    });
  }
  loadFile();

  return (
    <View class="absolute inset-0" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center gap-2 px-3 h-10"
        style={{ backgroundColor: colors().toolbar }}
      >
        <If when={p.back}>
          <Button compact icon="ArrowLeft" label="Back in Blame" action={() => p.back?.()} />
        </If>
        <Label text={t("Git Blame") + " · " + shortSha(p.sha)} bold />
        <Label text={p.path} grow />
        <If when={count() > 0}>
          <Button compact label="Find in Blame" icon="Search" action={find.open} />
          <Input
            accessibilityLabel="Blame line number"
            placeholder={t("Line")}
            style={{ ...fieldStyle(), width: 78 }}
            value={lineInput()}
            onChange={(e) => lineInput.set(e.value)}
            onSubmit={go}
          />
          <Button compact icon="ArrowRight" label="Go to line" disabled={!valid()} action={go} />
        </If>
        <Button label="Close versions" compact icon="X" action={p.close} />
      </View>
      <find.Bar />
      <If when={!!message() || !!p.fileError}>
        <View class="gap-2 p-3 items-start">
          <Label text={p.fileError || t(message())} wrap tone="negative" />
          <If when={!!p.fileError}>
            <Button label="Retry" action={loadFile} />
          </If>
        </View>
      </If>
      <If when={source() === null && !p.fileError && !message()}>
        <Label text={t("Loading…")} tone="muted" />
      </If>
      <If when={source() !== null && count() === 0}>
        <Label text={t("Empty file")} tone="muted" />
      </If>
      <If when={source() !== null && count() > 0}>
        <View class="flex-1 min-h-0" onLayout={(e) => viewportWidth.set(e.bounds.size.width)}>
          <View class="flex-1 min-h-0 flex-row">
            <View
              style={{
                width: railWidth(),
                overflow: "hidden",
                backgroundColor: colors().sidebar,
                borderRightWidth: 1,
                borderColor: colors().line,
              }}
            >
              <List
                testID="blame-rail"
                ref={(node) => (rail = node)}
                class="flex-1"
                each={numbers()}
                keyExtractor={String}
                estimatedItemSize={height()}
                scrollbar={false}
                onScroll={(e) => scrollRail(e.offset.y)}
              >
                {(number) => {
                  const line = () => rows().get(number());
                  const start = () => {
                    const current = line();
                    return (
                      !!current &&
                      (number() === firstVisible() ||
                        startsBlameGroup(current.sha, rows().get(number() - 1)?.sha))
                    );
                  };
                  return (
                    <View
                      role="button"
                      focusable={start()}
                      accessibilityLabel={"Line commit " + number()}
                      onPress={() => {
                        const value = line();
                        if (value) open(value);
                      }}
                      tooltip={line() ? <Hint literal label={details(line()!)} /> : undefined}
                      class="flex-row items-center hover:bg-black/5 dark:hover:bg-white/10"
                      style={{
                        height: height(),
                        overflow: "hidden",
                        backgroundColor:
                          selected() === number()
                            ? colors().selectedHover
                            : line() && line()!.sha === rows().get(selected())?.sha
                              ? colors().selected
                              : undefined,
                      }}
                    >
                      <View
                        style={{
                          width: 3,
                          height: height(),
                          backgroundColor: line() ? color(line()!.sha) : undefined,
                        }}
                      />
                      <If when={start()}>
                        <View class="flex-row items-center gap-1 pl-1">
                          <View style={{ width: 64 }}>
                            <Label mono size="small" text={shortSha(line()!.sha)} tone="accent" />
                          </View>
                          <View
                            style={{ flexShrink: 0 }}
                            onLayout={(e) => {
                              const author = line()?.author;
                              if (author) measureAuthor(author, e.bounds.size.width);
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: uiFamily(),
                                fontSize: type.meta,
                                color: colors().ink,
                                flexShrink: 0,
                              }}
                            >
                              {line()!.author}
                            </Text>
                          </View>
                        </View>
                      </If>
                    </View>
                  );
                }}
              </List>
            </View>
            <Editor
              ref={(node) => {
                editor = node;
                find.attach(node);
                if (initial > 1)
                  void Promise.resolve().then(() => {
                    if (editor === node) jump(initial);
                  });
              }}
              class="flex-1 min-w-0"
              accessibilityLabel="Blame code"
              testID="blame-code"
              search={find.search()}
              onSearchChange={(e) => find.report(e.result)}
              readOnly
              value={source() ?? ""}
              language={p.path}
              highlighting={prefs().syntax}
              fontFamily={prefs().family}
              fontSize={prefs().size}
              lineHeight={height()}
              lineNumbers
              softWrap={false}
              folding={false}
              scrollBeyondLastLine={false}
              styles={{ content: { paddingTop: 0, paddingBottom: 0 } }}
              onScroll={(e) => scrollCode(e.offset)}
              onSelectionChange={(e) => selected.set((e.selections.at(-1)?.head.line ?? 0) + 1)}
            />
          </View>
          <View
            class="flex-row items-center gap-2 px-2"
            style={{ height: 28, backgroundColor: colors().toolbar }}
          >
            <Label text={t("Line") + " " + selected()} size="meta" tone="muted" />
            <If when={rows().get(selected())}>
              {(line) => (
                <>
                  <HoverCard
                    placement="top"
                    style={{ width: 340 }}
                    trigger={
                      <View
                        accessibilityLabel="Blame commit summary"
                        role="button"
                        focusable
                        class="flex-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                        onPress={() => open(line())}
                      >
                        <Label text={details(line())} size="meta" tone="accent" />
                      </View>
                    }
                  >
                    <View class="gap-2">
                      <View class="flex-row items-center gap-2">
                        <Label mono grow text={shortSha(line().sha)} tone="accent" />
                        <CopyButton label="Copy blame SHA" text={line().sha} />
                      </View>
                      <Selectable>
                        <Label bold wrap text={line().title} />
                        <Label
                          wrap
                          text={line().author + " · " + formatDate(line().time, true)}
                          size="meta"
                        />
                        <Label wrap text={line().path ?? p.path} size="meta" tone="muted" />
                      </Selectable>
                    </View>
                  </HoverCard>
                  <Popover
                    open={showChange()}
                    onOpenChange={(e) => showChange.set(e.open)}
                    placement="top"
                    style={{ width: 390 }}
                    trigger={
                      <Trigger variant="ghost" size="xs" accessibilityLabel="Line diff">
                        {t("Line diff")}
                      </Trigger>
                    }
                  >
                    <View class="gap-2">
                      <Label
                        bold
                        text={
                          shortSha(line().sha) +
                          " · " +
                          t("Line") +
                          " " +
                          (line().original ?? line().number)
                        }
                      />
                      <If
                        when={typeof change() === "object" ? (change() as LineChange) : null}
                        else={<Label wrap text={t(String(change() || "Loading…"))} />}
                      >
                        {(data) => (
                          <>
                            <Scroll style={{ maxHeight: 220 }}>
                              <Selectable>
                                <Each of={data().lines}>
                                  {(raw) => (
                                    <Label
                                      mono
                                      wrap
                                      size="meta"
                                      tone={raw().startsWith("-") ? "negative" : "positive"}
                                      text={raw()}
                                    />
                                  )}
                                </Each>
                              </Selectable>
                            </Scroll>
                            <If when={p.follow && data().parentLine && line().previous}>
                              <Button
                                small
                                label="Trace previous version"
                                action={() => {
                                  const prev = line().previous,
                                    number = data().parentLine;
                                  if (prev && number) {
                                    showChange.set(false);
                                    p.follow?.(line().number, prev, number);
                                  }
                                }}
                              />
                            </If>
                          </>
                        )}
                      </If>
                    </View>
                  </Popover>
                </>
              )}
            </If>
            <If when={!!p.lineError}>
              <Label text={p.lineError ?? ""} tone="negative" size="meta" />
              <Button label="Retry" compact action={retry} />
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}
