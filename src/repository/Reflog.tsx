import { useCopy } from "../ui/Copy";
import { reflogMenu } from "./BranchMenu";
import { cleanup, effect, untracked, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { Menu } from "nsh/desktop";
import type { InputRef, ListRef } from "nsh/types";
import { colors, layout, rowHover, rowSelection } from "../design/theme";
import { reflogPage, reflogTime, sameEntry, type ReflogEntry } from "../git/reflog";
import { formatDate, formatExactDate } from "../settings/format";
import { t } from "../settings/i18n";
import { settings } from "../settings/store";
import { Button, FilterField, Hint, Label, ListStatus, searchStyle } from "../ui/Controls";
import { HistorySha } from "../ui/Sha";
import type { Workbench } from "./workbench";

function Columns(p: { entry?: ReflogEntry; width: number }) {
  return (
    <>
      <View class="flex-1" tooltip={p.entry ? <Hint literal label={p.entry.message} /> : undefined}>
        <Label
          text={p.entry?.message ?? t("Operation")}
          tone={p.entry ? "ink" : "muted"}
          size={p.entry ? "body" : "meta"}
        />
      </View>
      <If when={p.width >= 375}>
        <View
          style={{ width: p.width > 670 ? 158 : 75 }}
          tooltip={
            p.entry && Number.isFinite(reflogTime(p.entry.date)) ? (
              <Hint literal label={formatExactDate(reflogTime(p.entry.date))} />
            ) : undefined
          }
        >
          <Label
            size="meta"
            tone="muted"
            text={
              p.entry
                ? Number.isFinite(reflogTime(p.entry.date))
                  ? formatDate(reflogTime(p.entry.date))
                  : p.entry.date
                : t("Date")
            }
          />
        </View>
      </If>
      <If when={p.width > 670}>
        <View style={{ width: 76 }}>
          <If when={p.entry} else={<Label text="SHA" size="meta" tone="muted" />}>
            {(entry) => <HistorySha value={entry().commit.sha} />}
          </If>
        </View>
      </If>
    </>
  );
}
export function ReflogRow(p: { entry: ReflogEntry; width: number }) {
  return <Columns entry={p.entry} width={p.width} />;
}

export function Reflog(p: { w: Workbench }) {
  const w = p.w;
  const rows = signal<ReflogEntry[]>([]);
  const width = signal(800);
  const focused = signal(false);
  const selected = w.reflogEntry;
  let ref: ListRef | undefined, input: InputRef | undefined;
  let timer: number | undefined;
  let start = 0,
    more = false;
  let query = "";
  const { pageSize, pages } = settings().performance;
  const busy = () => w.busy().includes("Reflog");
  function load(direction: "older" | "newer" | "refresh" = "refresh") {
    const older = direction === "older",
      newer = direction === "newer";
    if (
      !w.reflog() ||
      (direction !== "refresh" && (busy() || timer !== undefined || w.errors().Reflog))
    )
      return;
    if ((older && !more) || (newer && !start)) return;
    const old = rows();
    // 翻页重读相邻一条，HEAD 移动时不能直接拼接不同时间的序号。
    const offset = older ? start + old.length - 1 : newer ? start - pageSize : start;
    const count = older || newer ? pageSize + 1 : Math.max(pageSize, old.length);
    void w.read(
      "Reflog",
      (git) => reflogPage(git, offset, count, query),
      (page) => {
        const part = page.rows;
        if (
          (older && (!part.length || !sameEntry(old[old.length - 1], part[0]))) ||
          (newer && (!part[pageSize] || !sameEntry(old[0], part[pageSize]))) ||
          (!part.length && offset > 0 && !older && !newer)
        ) {
          start = 0;
          rows.set([]);
          load();
          return;
        }
        const next = older
          ? [...old, ...part.slice(1)]
          : newer
            ? [...part.slice(0, pageSize), ...old]
            : part;
        const limit = pages * pageSize;
        start = newer ? offset : start;
        if (!newer) more = page.more;
        if (next.length > limit) {
          if (older) {
            next.splice(0, pageSize);
            start += pageSize;
          } else {
            next.length = limit;
            more = true;
          }
        }
        rows.set(next);
        if (!older && !newer) {
          const current = selected();
          if (current) {
            const match =
              next.find((row) => row.id === current.id && sameEntry(row, current)) ??
              next.find((row) => sameEntry(row, current)) ??
              null;
            if (match) selected.set(match);
            else w.leaveCommit();
          }
        }
      },
    );
  }
  effect(() => {
    const version = w.reflogRefresh();
    if (w.reflog() && version) untracked(() => load());
    else untracked(() => w.cancel("Reflog"));
  });
  effect(() => {
    if (w.focusSearch() && untracked(() => w.reflog())) {
      input?.focus();
      input?.selectAll();
    }
  });
  cleanup(() => {
    clearTimeout(timer);
    w.cancel("Reflog");
  });
  const copy = useCopy();
  return (
    <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View
        class="flex-row items-center px-3 gap-2 h-10"
        style={{ borderBottomWidth: 1, borderBottomColor: colors().line }}
      >
        <Button
          label="Back to History"
          compact
          icon="ArrowLeft"
          action={() => w.showReflog(false)}
        />
        <Label text="Reflog" size="title" bold />
        <View class="flex-1" />
        <FilterField width={Math.min(235, Math.max(80, width() - 240))}>
          <Input
            ref={(node) => {
              input = node;
            }}
            class="flex-1"
            accessibilityLabel="Search HEAD reflog"
            placeholder={t("Search HEAD reflog")}
            style={searchStyle()}
            onChange={(e) => {
              query = e.value;
              clearTimeout(timer);
              w.cancel("Reflog");
              start = 0;
              more = false;
              rows.set([]);
              ref?.scrollToOffset({ offset: 0, animated: false });
              timer = setTimeout(() => {
                timer = undefined;
                load();
              }, 180);
            }}
          />
        </FilterField>
        <Button
          label="Refresh"
          compact
          icon="RefreshCw"
          loading={busy()}
          disabled={busy()}
          action={() => load()}
        />
      </View>
      <View
        class="flex-row items-center h-7 px-4 gap-3"
        style={{
          backgroundColor: colors().toolbar,
          borderBottomWidth: 1,
          borderColor: colors().line,
        }}
      >
        <Columns width={width()} />
      </View>
      <If when={!rows().length || !!w.errors().Reflog}>
        <View class="px-3">
          <ListStatus loading={busy()} error={w.errors().Reflog} empty="No reflog entries" />
        </View>
      </If>
      <List
        testID="reflog-list"
        class="flex-1"
        each={rows()}
        keyExtractor={(row) => row.id}
        ref={(node) => {
          ref = node;
        }}
        estimatedItemSize={layout.historyRow}
        maintainVisibleContentPosition={{}}
        onLoadMore={() => load("older")}
        onLoadMoreAtStart={() => load("newer")}
        loadMoreThreshold={1}
        focusable
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => focused.set(false)}
        captureKeys={["up", "down"]}
        onKeyDown={(e) => {
          if (e.isComposing) return;
          const current = selected();
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          const i = rows().findIndex((row) => row.id === current?.id);
          const index = i < 0 ? 0 : i + step;
          if (rows()[index]) {
            w.selectReflog(rows()[index]);
            ref?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
          }
        }}
      >
        {(row) => {
          const active = () => selected()?.id === row().id && sameEntry(selected()!, row());
          return (
            <View
              class="flex-row items-center px-4 gap-3"
              hoverStyle={rowHover(active(), focused())}
              style={{
                height: layout.historyRow,
                backgroundColor: rowSelection(active(), focused()),
              }}
              accessibilityLabel={row().id}
              accessibilityState={{ selected: active() }}
              onPress={() => {
                ref?.focus();
                w.selectReflog(row());
              }}
              onContextMenu={(e) => {
                void Menu.popup(reflogMenu(w, row(), copy), e.pagePosition).catch((error) =>
                  w.errors.update((old) => ({ ...old, Menu: String(error) })),
                );
              }}
            >
              <ReflogRow entry={row()} width={width()} />
            </View>
          );
        }}
      </List>
    </View>
  );
}
