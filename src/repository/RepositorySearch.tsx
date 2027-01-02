import { PaletteField, paletteField, SearchModes, type ChangeMode } from "./SearchModes";
import { Empty, EmptyHeader, EmptyTitle, Input } from "nsh-ui";
import { Input as SearchInput } from "nsh/base";
import { keymap, effect, cleanup, computed, List, signal, View } from "nsh";
import { colors } from "../design/theme";
import { searchRepository, type SearchHit, type SearchOptions } from "../git/search";
import { chinese, t } from "../settings/i18n";
import { Check } from "../ui/Check";
import { Button, Hint, Label, ListStatus } from "../ui/Controls";
import { shade, surface } from "../ui/Dialog";
import { listNavigation, pickerEscape } from "../ui/listNavigation";
import { Icon } from "../ui/Icon";
import { shortPath } from "../ui/shortPath";
import type { Workbench } from "./workbench";

export function RepositorySearch(p: {
  initialQuery?: string;
  changeMode?: ChangeMode;
  w: Workbench;
}) {
  const w = p.w;
  const compact = signal(false);
  const key = "Search in Repository";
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
  // 结果列表与预览各占一半高度；小结果集也保证预览内容不被压缩。
  const previewHeight = () =>
    rows().length ? 40 + Math.max(...rows().map((hit) => hit.context.length)) * 19 : 0;
  const resultsHeight = () => rows().length * 30 + groups().size * 42;
  const popupHeight = () =>
    Math.min(680, 190 + Math.max(previewHeight() + resultsHeight(), previewHeight() * 2));
  const close = () => {
    w.searchOpen.set(false);
    w.restoreFocus();
  };
  const composing = pickerEscape(close);
  const id = (h: SearchHit) => h.path + "\0" + h.line;
  const nav = listNavigation(rows, id, () => w.lastSearch?.selected, composing);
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
  function filter(name: "folder" | "extension", label: string) {
    return (
      <Input
        accessibilityLabel={label}
        onFocus={nav.onFocus}
        onBlur={nav.onBlur}
        placeholder={t(label)}
        value={options()[name]}
        style={name === "extension" ? { width: 136, maxWidth: "36%" } : { flex: 1 }}
        onChange={(e) => update({ [name]: e.value })}
        onCompositionChange={(e) => composition(e.composing)}
      />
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
        <If when={p.changeMode}>
          {(change) => (
            <SearchModes mode="Text" change={(mode) => change()(mode, options().query)} />
          )}
        </If>
        <View class="flex-row items-center gap-2">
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
          <View class="flex-row gap-2 items-center">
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
          </View>
          <If when={busy()}>
            <Button label="Cancel" action={() => w.cancel(key)} />
          </If>
          <Button compact icon="X" label="Close search" action={close} />
        </View>
        <View class="flex-row items-center gap-2">
          {filter("folder", "Relative folder")}
          {filter("extension", "File extension")}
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
          estimatedItemSize={34}
          each={rows()}
          keyExtractor={id}
          ref={(node) => nav.bind(node)}
          onViewableItemsChange={(e) => nav.visible(e.viewableItems)}
        >
          {(hit) => (
            <View style={{ paddingBottom: 2 }}>
              <If when={groups().get(hit().path)?.first === hit()}>
                <View
                  class="px-2 py-1 mt-2 mb-1 flex-row items-center gap-2 rounded-md"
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
                class="flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                role="button"
                accessibilityLabel={hit().path + ":" + hit().line}
                testID={hit() === nav.active() ? "active-search-result" : undefined}
                tooltip={<Hint literal label={hit().path} />}
                onPress={(e) => {
                  if (e.clickCount === 2) open(hit());
                  else nav.select(hit());
                }}
                style={{
                  height: 28,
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
        <If when={nav.active()}>{(hit) => <SearchPreview hit={hit()} fill />}</If>
      </View>
    </>
  );
}

function MatchedText(p: { hit: SearchHit; preserveIndent?: boolean }) {
  return (
    <View class="flex-row items-center flex-1 overflow-hidden">
      <View style={{ maxWidth: "38%" }}>
        <Label
          mono
          size="meta"
          textOverflow="ellipsis-start"
          text={p.preserveIndent ? p.hit.before : p.hit.before.trimStart()}
        />
      </View>
      <View class="rounded px-0.5" style={{ maxWidth: "58%", backgroundColor: colors().addition }}>
        <Label mono size="meta" bold text={p.hit.match} />
      </View>
      <Label grow mono size="meta" text={p.hit.after} />
    </View>
  );
}

export function SearchPreview(p: { hit: SearchHit; fill?: boolean }) {
  return (
    <View
      class={p.fill ? "rounded-md py-1 overflow-hidden" : "rounded-md py-1"}
      selectable
      style={{
        backgroundColor: colors().sidebar,
        flexShrink: p.fill ? undefined : 0,
        flex: p.fill ? 1 : undefined,
        minHeight: p.fill ? 0 : undefined,
      }}
    >
      <View class="px-2 flex-row gap-2 items-center" style={{ height: 24 }}>
        <Icon name="FileText" size={14} color={colors().muted} />
        <Label grow size="meta" textOverflow="ellipsis-middle" text={p.hit.path} />
        <Label mono size="meta" tone="muted" text={p.hit.line + ":" + (p.hit.column + 1)} />
      </View>
      <Each of={p.hit.context}>
        {(row) => (
          <View
            class="px-2 flex-row gap-2 items-center"
            style={{
              height: 19,
              backgroundColor: row().line === p.hit.line ? colors().selected : undefined,
            }}
          >
            <View style={{ width: 40 }}>
              <Label
                mono
                tone={row().line === p.hit.line ? "accent" : "muted"}
                size="meta"
                text={String(row().line)}
              />
            </View>
            <If when={row().line === p.hit.line}>
              <MatchedText hit={p.hit} preserveIndent />
            </If>
            <If when={row().line !== p.hit.line}>
              <Label mono grow size="meta" text={row().text} />
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}
