import { cleanup, colorScheme, List, signal, Text, View } from "nsh";
import { Editor, type EditorRef } from "nsh/base";
import type { ListRef } from "nsh/types";
import {
  blame,
  blameLineCount,
  blamePageStart,
  pageSize,
  startsBlameGroup,
  type Line,
} from "../git/blame";
import { readPreview } from "../git/previewLimit";
import { shortSha } from "../git/parse";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";
import { blameLabel } from "../ui/files/blameLabel";
import { t } from "../settings/i18n";
import { Button, Hint, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function Blame(p: { w: Workbench; sha: string; path: string; close: () => void }) {
  const w = p.w;
  const source = signal<string | null>(null);
  const message = signal("");
  const rows = signal(new Map<number, Line>());
  const count = signal(0);
  const selected = signal(1);
  const firstVisible = signal(1);
  const lastVisible = signal(1);
  const authorWidths = signal(new Map<string, number>());
  const viewportWidth = signal(0);
  const loaded = new Set<number>();
  const prefs = w.diffOptions;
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
  let codeY = 0,
    railY = 0,
    codeTarget: number | undefined,
    railTarget: number | undefined;
  let pending = "";

  function open(line: Line) {
    w.jump(line.sha, line.path ?? p.path);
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
    w.cancel("Blame lines");
    pending = key;
    if (!pages.length) return;
    void w
      .read(
        "Blame lines",
        async (git) => {
          const result: { start: number; lines: Line[] }[] = [];
          for (const start of pages)
            result.push({ start, lines: await blame(git, p.sha, p.path, start) });
          return result;
        },
        (result) => {
          const next = new Map(rows());
          for (const page of result) {
            loaded.add(page.start);
            for (const line of page.lines) next.set(line.number, line);
          }
          rows.set(next);
        },
      )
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
  function scrollCode(y: number) {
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
      editor?.setScrollOffset({ x: 0, y });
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
    w.cancel("Blame file");
    w.cancel("Blame lines");
    w.clearError("Blame file");
    w.clearError("Blame lines");
  });
  void w.read(
    "Blame file",
    (git) => readPreview(git, ["show", "--no-ext-diff", "--no-textconv", p.sha + ":" + p.path]),
    (result) => {
      if (result.text === undefined || result.text.includes("\uFFFD")) {
        message.set(result.message ?? "Non-UTF-8 content · preview unavailable");
        return;
      }
      const n = blameLineCount(result.text);
      count.set(n);
      source.set(result.text);
      if (n) loadPages(1, Math.min(n, pageSize));
      schedule();
    },
  );

  return (
    <View class="absolute inset-0" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center gap-2 px-3 h-10"
        style={{ backgroundColor: colors().toolbar }}
      >
        <Label text={t("Git Blame") + " · " + shortSha(p.sha)} bold />
        <Label text={p.path} grow />
        <Button label="Close versions" compact icon="X" action={p.close} />
      </View>
      <If when={!!message() || !!w.errors()["Blame file"]}>
        <Label text={w.errors()["Blame file"] || message()} tone="negative" />
      </If>
      <If when={source() === null && !w.errors()["Blame file"] && !message()}>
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
                        backgroundColor: selected() === number() ? colors().selected : undefined,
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
              ref={(node) => (editor = node)}
              class="flex-1 min-w-0"
              accessibilityLabel="Blame code"
              testID="blame-code"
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
              onScroll={(e) => scrollCode(e.offset.y)}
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
                <View
                  role="button"
                  focusable
                  class="flex-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                  onPress={() => open(line())}
                  tooltip={<Hint literal label={details(line())} />}
                >
                  <Label text={details(line())} size="meta" tone="accent" />
                </View>
              )}
            </If>
            <If when={!!w.errors()["Blame lines"]}>
              <Label text={w.errors()["Blame lines"]} tone="negative" size="meta" />
              <Button label="Retry" compact action={retry} />
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}
