import { PaletteField, paletteField, SearchModes, type ChangeMode } from "./SearchModes";
import { Empty, EmptyHeader, EmptyTitle, Input } from "nsh-ui";
import { Editor, Input as SearchInput, type EditorDecoration, type EditorRef } from "nsh/base";
import { keymap, effect, cleanup, computed, List, signal, token, View } from "nsh";
import { colors } from "../design/theme";
import { searchRepository, type SearchHit, type SearchOptions } from "../git/search";
import { openDocument } from "../git/editor";
import { chinese, t } from "../settings/i18n";
import * as Storage from "../settings/storage";
import { codeStyle } from "../settings/code";
import { Check } from "../ui/Check";
import { Button, Hint, Label, ListStatus } from "../ui/Controls";
import { shade, surface } from "../ui/Dialog";
import { listNavigation, pickerEscape } from "../ui/listNavigation";
import { Icon } from "../ui/Icon";
import { shortPath } from "../ui/shortPath";
import { WrapButton } from "../ui/diff/WrapButton";
import type { Workbench } from "./workbench";

const wrapKey = "search.preview.wrap";

export function RepositorySearch(p: {
  initialQuery?: string;
  changeMode?: ChangeMode;
  w: Workbench;
}) {
  const w = p.w;
  const compact = signal(false);
  const key = "Search in Repository";
  const previewKey = "Search preview";
  const options = signal<SearchOptions>(
    w.lastSearch?.options ?? {
      query: "",
      folder: "",
      extension: "",
      word: false,
      matchCase: false,
      untracked: false,
    },
  );
  const results = signal(w.lastSearch?.results);
  const page = signal(w.lastSearch?.page ?? 0);
  const rows = computed(() => results()?.hits.slice(page() * 50, page() * 50 + 50) ?? []);
  // 分页仍以命中行为单位，跨页文件在每页重复标题，键盘导航跳过标题。
  const groups = computed(() => {
    const map = new Map<string, { first: SearchHit; count: number }>();
    for (const hit of rows()) {
      const group = map.get(hit.path);
      if (group) group.count++;
      else map.set(hit.path, { first: hit, count: 1 });
    }
    return map;
  });
  const summary = computed(() => {
    const list = results()?.hits ?? [];
    const count = list.length + (results()?.limited ? "+" : "");
    const files = new Set(list.map((hit) => hit.path)).size;
    return chinese()
      ? count + " 个匹配行 · " + files + " 个文件"
      : count +
          (list.length === 1 ? " matching line" : " matching lines") +
          " · " +
          files +
          (files === 1 ? " file" : " files");
  });
  const error = signal("");
  const busy = () => w.busy().includes(key);
  // 搜索结果与只读编辑器预览各占剩余高度的一半。
  const resultsHeight = () => rows().length * 24 + groups().size * 34;
  const popupHeight = () =>
    rows().length ? Math.min(680, Math.max(360, 160 + resultsHeight() * 2)) : 220;
  // 搜索预览的换行独立保存，不随其他编辑器的 Soft Wrap 设置变化。
  const wrap = signal(false);
  let wrapChanged = false,
    alive = true;
  cleanup(() => {
    alive = false;
  });
  void Storage.getItem(wrapKey)
    .then((raw) => {
      if (alive && !wrapChanged && raw === "true") wrap.set(true);
    })
    .catch(() => {});
  function toggleWrap() {
    wrapChanged = true;
    const next = !wrap();
    wrap.set(next);
    void Storage.setItem(wrapKey, String(next)).catch(() => {});
  }
  const close = () => {
    w.searchOpen.set(false);
    w.restoreFocus();
  };
  const composing = pickerEscape(close);
  const id = (h: SearchHit) => h.path + "\0" + h.line;
  const nav = listNavigation(rows, id, () => w.lastSearch?.selected, composing);
  // 同一文件的多条命中共用全文缓存，切换行号无需重新读取。
  const previewCache = new Map<string, string>();
  const preview = signal<{
    key: string;
    text?: string;
    error?: string;
    loading?: boolean;
  } | null>(null);
  effect(() => {
    const hit = nav.active();
    if (!hit) {
      w.cancel(previewKey);
      preview.set(null);
      return;
    }
    const hitKey = id(hit);
    const cached = previewCache.get(hit.path);
    if (cached !== undefined) {
      w.cancel(previewKey);
      preview.set({ key: hitKey, text: cached });
      return;
    }
    preview.set({ key: hitKey, loading: true });
    void w.read(
      previewKey,
      async (git) => {
        try {
          return { text: (await openDocument(git, hit.path)).text };
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) };
        }
      },
      (result) => {
        if (result.text !== undefined) previewCache.set(hit.path, result.text);
        const active = nav.active();
        if (!active || id(active) !== hitKey) return;
        preview.set(
          result.text !== undefined
            ? { key: hitKey, text: result.text }
            : { key: hitKey, error: result.error ?? t("Unavailable") },
        );
      },
    );
  });
  // 只在查询条件变化时排队，保留重开面板时的结果，取消后也不会自动重试。
  let pending = false;
  let delay: number | undefined;
  function schedule() {
    clearTimeout(delay);
    if (pending && !composing()) delay = setTimeout(search, 300);
  }
  function composition(active: boolean) {
    composing.set(active);
    schedule();
  }
  cleanup(() => {
    clearTimeout(delay);
    w.cancel(key);
    w.cancel(previewKey);
  });
  effect(() => {
    if (!composing())
      return keymap.bind(
        "enter",
        () => {
          const hit = nav.active();
          if (hit) open(hit);
          else search();
        },
        { when: "always", overFocused: true },
      );
  });
  function update(patch: Partial<SearchOptions>) {
    w.cancel(key);
    previewCache.clear();
    options.set({ ...options(), ...patch });
    results.set(undefined);
    error.set("");
    page.set(0);
    nav.reset();
    w.lastSearch = { options: options(), page: 0 };
    pending = !!options().query;
    schedule();
  }
  if (p.initialQuery && p.initialQuery !== options().query) update({ query: p.initialQuery });
  function search() {
    if (busy() || composing() || !options().query) return;
    clearTimeout(delay);
    pending = false;
    const request = options();
    error.set("");
    page.set(0);
    nav.reset();
    previewCache.clear();
    results.set(undefined);
    w.lastSearch = { options: request, page: 0 };
    void w.read(
      key,
      (git) => searchRepository(git, request).catch((e) => String(e)),
      (value) => {
        if (typeof value === "string") error.set(value);
        else {
          results.set(value);
          w.lastSearch = { options: request, results: value, page: 0 };
        }
      },
    );
  }
  function open(hit: SearchHit) {
    if (w.writing()) return;
    w.lastSearch = { options: options(), results: results(), page: page(), selected: id(hit) };
    w.searchOpen.set(false);
    if (w.files().some((f) => f.path === hit.path && f.source === "conflict"))
      w.showInChanges(hit.path);
    else w.openEditor(hit.path, hit.line, hit);
  }
  function move(step: number) {
    page.update((n) => n + step);
    nav.reset();
  }
  function filter(name: "folder" | "extension", label: string, grow: number) {
    return (
      <View style={{ flex: grow, minWidth: 0 }}>
        <Input
          accessibilityLabel={label}
          onFocus={nav.onFocus}
          onBlur={nav.onBlur}
          placeholder={t(label)}
          value={options()[name]}
          onChange={(e) => update({ [name]: e.value })}
          onCompositionChange={(e) => composition(e.composing)}
        />
      </View>
    );
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute gap-2 p-3 shadow-lg"
        onLayout={(e) => compact.set(e.bounds.size.width < 680)}
        style={{
          ...surface("popover"),
          top: 54,
          left: "16%",
          right: "16%",
          height: popupHeight(),
          maxHeight: "84%",
        }}
      >
        <View class="flex-row items-center gap-2">
          <If when={p.changeMode}>
            {(change) => (
              <SearchModes mode="Text" change={(mode) => change()(mode, options().query)} />
            )}
          </If>
          <View class="flex-1" />
          <View class="flex-row items-center gap-2">
            <Check
              small
              name="Match case"
              hint="Match case"
              label={compact() ? "Aa" : "Match case"}
              checked={options().matchCase}
              action={() => update({ matchCase: !options().matchCase })}
            />
            <Check
              small
              name="Whole word"
              hint="Whole word"
              label={compact() ? (chinese() ? "全词" : "Word") : "Whole word"}
              checked={options().word}
              action={() => update({ word: !options().word })}
            />
            <Check
              small
              name="Include untracked"
              hint="Include untracked"
              label={compact() ? "Untracked" : "Include untracked"}
              checked={options().untracked}
              action={() => update({ untracked: !options().untracked })}
            />
            <If when={busy()}>
              <Button label="Cancel" action={() => w.cancel(key)} />
            </If>
          </View>
        </View>
        <View class="flex-row items-center gap-2">
          <View style={{ flex: 3, minWidth: 0 }}>
            <PaletteField>
              <SearchInput
                autoFocus
                selectTextOnFocus
                accessibilityLabel={key}
                placeholder={t(key)}
                style={paletteField()}
                value={options().query}
                onFocus={nav.onFocus}
                onBlur={nav.onBlur}
                onCompositionChange={(e) => composition(e.composing)}
                onChange={(e) => update({ query: e.value })}
              />
            </PaletteField>
          </View>
          {filter("folder", "Relative folder", 2)}
          {filter("extension", "File extension", 1)}
        </View>
        <If when={busy() || !!error()}>
          <If when={!!error() && !busy()}>
            <Button label="Retry" action={search} />
          </If>
          <ListStatus loading={busy()} error={error()} empty="No results" />
        </If>
        <If when={!busy() && !error() && !!results() && !rows().length}>
          <Empty class="py-3">
            <EmptyHeader>
              <EmptyTitle>{t("No results")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </If>
        <If when={rows().length}>
          <View class="flex-row items-center gap-1">
            <Label grow size="meta" tone="muted" text={summary()} />
            <If when={(results()?.hits.length ?? 0) > 50}>
              <Button
                compact
                small
                icon="ArrowLeft"
                label="Previous page"
                disabled={!page()}
                action={() => move(-1)}
              />
              <Label
                size="meta"
                text={page() + 1 + " / " + Math.ceil((results()?.hits.length ?? 0) / 50)}
              />
              <Button
                compact
                small
                icon="ArrowRight"
                label="Next page"
                disabled={(page() + 1) * 50 >= (results()?.hits.length ?? 0)}
                action={() => move(1)}
              />
            </If>
          </View>
        </If>
        <If when={results()?.limited}>
          <Label
            size="meta"
            tone="modified"
            text={
              chinese()
                ? "仅显示前 1000 条结果，请缩小搜索范围"
                : "Showing the first 1,000 matches. Narrow your search."
            }
          />
        </If>
        <List
          class="flex-1 min-h-0"
          estimatedItemSize={28}
          each={rows()}
          keyExtractor={id}
          ref={(node) => nav.bind(node)}
          onViewableItemsChange={(e) => nav.visible(e.viewableItems)}
        >
          {(hit) => (
            <View>
              <If when={groups().get(hit().path)?.first === hit()}>
                <View
                  class="px-2 py-1 mt-1 flex-row items-center gap-2 rounded-md"
                  style={{ backgroundColor: colors().sidebar }}
                  tooltip={<Hint literal label={hit().path} />}
                >
                  <Icon name="FileText" size={14} color={colors().muted} />
                  <Label
                    bold
                    text={hit().path.slice(hit().path.lastIndexOf("/") + 1)}
                    textOverflow="ellipsis-middle"
                  />
                  <Label
                    grow
                    size="meta"
                    tone="muted"
                    textOverflow="ellipsis-middle"
                    text={shortPath(hit().path.slice(0, hit().path.lastIndexOf("/") + 1))}
                  />
                  <Label
                    size="small"
                    tone="muted"
                    text={String(groups().get(hit().path)?.count ?? 0)}
                  />
                </View>
              </If>
              <View
                class="flex-row items-center gap-2 px-2 rounded-md"
                role="button"
                accessibilityLabel={hit().path + ":" + hit().line}
                testID={hit() === nav.active() ? "active-search-result" : undefined}
                tooltip={<Hint literal label={hit().path} />}
                onPress={(e) => {
                  if (e.clickCount === 2) open(hit());
                  else nav.select(hit());
                }}
                style={{
                  height: 24,
                  backgroundColor: hit() === nav.active() ? colors().selected : undefined,
                }}
              >
                <View style={{ width: 40 }}>
                  <Label mono size="meta" tone="muted" text={String(hit().line)} />
                </View>
                <MatchedText hit={hit()} />
              </View>
            </View>
          )}
        </List>
        <If when={nav.active()}>
          {(hit) => {
            const data = () => {
              const item = preview();
              return item && item.key === id(hit()) ? item : null;
            };
            return (
              <SearchPreview
                hit={hit()}
                text={data()?.text}
                loading={!data()?.text && !data()?.error}
                error={data()?.error}
                wrap={wrap()}
                toggleWrap={toggleWrap}
                fill
              />
            );
          }}
        </If>
      </View>
    </>
  );
}

// 搜索命中使用主题的警告橙色，而不是 Git 新增行的淡绿色。
function matchHighlight() {
  return token("warning").slice(0, 7) + "59";
}

function MatchedText(p: { hit: SearchHit }) {
  return (
    <View class="flex-row items-center flex-1 overflow-hidden">
      <View style={{ maxWidth: "38%" }}>
        <Label mono size="meta" textOverflow="ellipsis-start" text={p.hit.before.trimStart()} />
      </View>
      <View class="rounded px-0.5" style={{ maxWidth: "58%", backgroundColor: matchHighlight() }}>
        <Label mono size="meta" bold text={p.hit.match} />
      </View>
      <Label grow mono size="meta" text={p.hit.after} />
    </View>
  );
}

interface HitPosition {
  line: number;
  column: number;
  length: number;
  lineLength: number;
}

function hitPosition(text: string, hit: SearchHit): HitPosition {
  const target = Math.max(0, hit.line - 1);
  let offset = 0,
    line = 0;
  while (line < target) {
    const end = text.indexOf("\n", offset);
    if (end < 0) break;
    offset = end + 1;
    line++;
  }
  const end = text.indexOf("\n", offset);
  const lineLength = (end < 0 ? text.length : end) - offset;
  const column = Math.max(0, Math.min(hit.column, lineLength));
  const length =
    hit.match.length <= lineLength - column && text.startsWith(hit.match, offset + column)
      ? hit.match.length
      : 0;
  return { line, column, length, lineLength };
}

function revealHit(node: EditorRef, hit: SearchHit, text: string) {
  const pos = hitPosition(text, hit);
  const start = { line: pos.line, column: pos.column };
  node.setSelections([
    { anchor: start, head: { line: pos.line, column: pos.column + pos.length } },
  ]);
  node.revealPosition(start, true);
}

export function SearchPreview(p: {
  hit: SearchHit;
  text?: string;
  loading?: boolean;
  error?: string;
  fill?: boolean;
  wrap?: boolean;
  toggleWrap?: () => void;
}) {
  let editor: EditorRef | undefined;
  const prefs = codeStyle;
  const position = computed(() => (p.text == null ? null : hitPosition(p.text, p.hit)));
  const decorations = computed((): EditorDecoration[] => {
    const pos = position();
    if (!pos) return [];
    const marks: EditorDecoration[] = [
      {
        range: {
          start: { line: pos.line, column: 0 },
          end: { line: pos.line, column: pos.lineLength },
        },
        lineStyle: { backgroundColor: colors().selected },
      },
    ];
    if (pos.length > 0)
      marks.push({
        range: {
          start: { line: pos.line, column: pos.column },
          end: { line: pos.line, column: pos.column + pos.length },
        },
        style: { backgroundColor: matchHighlight() },
      });
    return marks;
  });
  effect(() => {
    const text = p.text;
    const hit = p.hit;
    if (!editor || text == null) return;
    const node = editor;
    const timer = setTimeout(() => {
      if (editor === node) revealHit(node, hit, text);
    }, 0);
    cleanup(() => clearTimeout(timer));
  });
  return (
    <View
      class="rounded-md overflow-hidden"
      style={{
        backgroundColor: colors().sidebar,
        flexShrink: p.fill ? undefined : 0,
        flex: p.fill ? 1 : undefined,
        minHeight: p.fill ? 0 : undefined,
        height: p.fill ? undefined : 220,
      }}
    >
      <View class="px-2 flex-row gap-2 items-center" style={{ height: 28, flexShrink: 0 }}>
        <Icon name="FileText" size={14} color={colors().muted} />
        <Label grow size="meta" textOverflow="ellipsis-middle" text={p.hit.path} />
        <Label mono size="meta" tone="muted" text={p.hit.line + ":" + (p.hit.column + 1)} />
        <If when={p.toggleWrap}>
          <WrapButton wrap={!!p.wrap} toggle={() => p.toggleWrap?.()} />
        </If>
      </View>
      <View
        class="flex-1 min-h-0"
        style={{
          backgroundColor: colors().canvas,
          borderTopWidth: 1,
          borderColor: colors().line,
        }}
      >
        <If when={p.loading && p.text == null}>
          <View class="flex-1 items-center justify-center">
            <Label text={t("Loading…")} tone="muted" />
          </View>
        </If>
        <If when={!!p.error && p.text == null}>
          <View class="flex-1 items-center justify-center px-3">
            <Label text={t(p.error!)} tone="muted" />
          </View>
        </If>
        <If when={p.text != null}>
          <Editor
            ref={(node) => {
              editor = node;
            }}
            class="flex-1"
            testID="search-preview-editor"
            accessibilityLabel="Search preview"
            readOnly
            value={p.text}
            language={p.hit.path}
            lineNumbers={prefs().numbers}
            softWrap={!!p.wrap}
            fontFamily={prefs().family}
            fontSize={prefs().size}
            lineHeight={prefs().size + prefs().spacing}
            highlighting={prefs().syntax}
            decorations={decorations()}
          />
        </If>
      </View>
    </View>
  );
}
