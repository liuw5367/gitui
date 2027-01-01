import { PaletteField, paletteField, SearchModes, type ChangeMode } from "./SearchModes";
import { shortPath } from "../ui/shortPath";
import { listNavigation, pickerEscape } from "../ui/listNavigation";
import { computed, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import type { Change } from "../git/parse";
import { shade, surface } from "../ui/Dialog";
import { Button, Hint, Label, ListStatus } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { fileIcon } from "../ui/files/appearance";

// 一次遍历筛掉已删除文件，避免按每条最近记录重复扫描整个仓库。
export function recentFirst(files: Change[], paths: string[]) {
  if (!paths.length) return files;
  const rank = new Map(paths.map((path, i) => [path, i]));
  const recent: Change[] = [];
  const rest: Change[] = [];
  for (const file of files) {
    const index = rank.get(file.path);
    if (index === undefined) rest.push(file);
    else recent[index] = file;
  }
  return recent.filter(Boolean).concat(rest);
}

// 优先文件名、其次完整路径，最后按顺序匹配不连续字符。只保留前十项。
export function fileMatches(files: Change[], value: string) {
  const q = value.toLowerCase().trim();
  if (!q) return files.slice(0, 10);
  const chars = Array.from(q);
  const buckets: Change[][] = [[], [], [], []];
  for (const file of files) {
    const path = file.path.toLowerCase(),
      name = path.slice(path.lastIndexOf("/") + 1);
    const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : path.includes(q) ? 2 : 3;
    if (buckets[rank].length === 10) continue;
    if (rank === 3) {
      let pos = 0;
      for (const char of path) if (char === chars[pos]) pos++;
      if (pos !== chars.length) continue;
    }
    buckets[rank].push(file);
    if (buckets[0].length === 10) break;
  }
  return buckets.flat().slice(0, 10);
}
export function fileQuery(files: Change[], value: string) {
  const query = value.trim();
  // 只把末尾冒号后的正整数当作行号，磁盘上同名的真实路径优先。
  const match = /^(.+):([1-9][0-9]*)$/.exec(query);
  if (!match || !Number.isSafeInteger(Number(match[2])) || files.some((f) => f.path === query))
    return { query, line: null };
  return { query: match[1], line: Number(match[2]) };
}
export function QuickFile(p: {
  initialQuery?: string;
  changeMode?: ChangeMode;
  loading: boolean;
  error?: string;
  retry: () => void;
  files: Change[];
  open: (f: Change, line: number | null) => void;
  recent?: string[];
  close: () => void;
}) {
  const query = signal(p.initialQuery ?? ""),
    target = computed(() => fileQuery(p.files, query())),
    hits = computed(() => fileMatches(p.files, target().query));
  const composing = pickerEscape(p.close);
  const nav = listNavigation(
    hits,
    (file) => file.path,
    () => undefined,
    composing,
  );
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={p.close} />
      <View
        class="absolute gap-1.5 p-3 shadow-lg"
        style={{ ...surface("popover"), left: "16%", right: "16%", top: 54, maxHeight: "84%" }}
      >
        <If when={p.changeMode}>
          {(change) => <SearchModes mode="File names" change={(mode) => change()(mode, query())} />}
        </If>
        <PaletteField>
          <Input
            autoFocus
            accessibilityLabel="Find file by name"
            style={paletteField()}
            placeholder={t("File name or path:line")}
            value={query()}
            onChange={(e) => {
              query.set(e.value);
              nav.reset();
            }}
            onCompositionChange={(e) => composing.set(e.composing)}
            onFocus={nav.onFocus}
            onBlur={nav.onBlur}
            onSubmit={() => {
              const f = nav.active();
              if (f && !composing()) p.open(f, target().line);
            }}
          />
        </PaletteField>
        <If when={p.loading}>
          <Label text={t("Loading…")} tone="muted" />
        </If>
        <If when={!p.loading && p.error}>
          <View class="flex-row items-center gap-2" selectable>
            <Label text={p.error ?? ""} tone="negative" grow />
            <Button small label="Retry" action={p.retry} />
          </View>
        </If>
        <If when={!p.loading && !p.error && !hits().length}>
          <View class="flex-row items-center justify-between">
            <ListStatus filtered={!!query().trim()} empty="No files" noMatch="No matching files" />
            <If when={query().trim()}>
              <Button
                small
                label="Clear"
                action={() => {
                  query.set("");
                  nav.reset();
                }}
              />
            </If>
          </View>
        </If>
        <List
          each={hits()}
          keyExtractor={(file) => file.path}
          estimatedItemSize={34}
          style={{ height: hits().length * 34, flexShrink: 1 }}
          ref={(node) => nav.bind(node)}
          onViewableItemsChange={(e) => nav.visible(e.viewableItems)}
        >
          {(file) => (
            <View
              class="flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
              role="button"
              accessibilityLabel={"Open " + file().path}
              testID={file().path === nav.active()?.path ? "active-search-result" : undefined}
              tooltip={<Hint literal label={file().path} />}
              onPress={() => p.open(file(), target().line)}
              style={{
                height: 34,
                backgroundColor: file().path === nav.active()?.path ? colors().selected : undefined,
              }}
            >
              <Icon name={fileIcon(file())} size={16} color={colors().muted} />
              <Label
                bold
                text={file().path.slice(file().path.lastIndexOf("/") + 1)}
                textOverflow="ellipsis-middle"
              />
              <Label
                grow
                size="meta"
                tone="muted"
                textOverflow="ellipsis-middle"
                text={shortPath(file().path.slice(0, file().path.lastIndexOf("/") + 1))}
              />
              <If when={target().line}>
                {(line) => <Label size="meta" tone="muted" text={":" + line()} />}
              </If>
              <If when={!query() && p.recent?.includes(file().path)}>
                <Icon name="RotateCcwClock" size={12} color={colors().muted} />
              </If>
            </View>
          )}
        </List>
      </View>
    </>
  );
}
