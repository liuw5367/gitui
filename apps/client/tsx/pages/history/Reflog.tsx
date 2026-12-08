import { cleanup, effect, signal, View } from "nsh";
import { DataTable as NativeDataTable, type DataTableCell } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppField } from "../../ui/Field";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface ReflogEntry {
  index: number;
  short: string;
  sha: string;
  action: string;
  summary: string;
  timestamp: number;
  date: string;
}

interface ReflogSnapshot {
  labels: Record<string, string>;
  data: {
    loaded: boolean;
    loading: boolean;
    error: string | null;
    tabId: number;
    path: string;
    entries: ReflogEntry[];
    query: string;
    page: { loading: boolean; hasMore: boolean; error: string | null };
  };
}

interface SelectionSnapshot {
  index: number | null;
}

function visibleEntries(entries: ReflogEntry[], query: string) {
  const needle = query.toLowerCase();
  if (!needle) return entries;
  return entries.filter((entry) => entry.action.toLowerCase().includes(needle)
    || entry.summary.toLowerCase().includes(needle)
    || entry.short.toLowerCase().includes(needle));
}

/** TSX owner of the paginated Reflog list; native DiffView and Refs commands remain shared. */
export function Reflog(props: { api: () => AppContentRef | undefined }) {
  const state = signal<ReflogSnapshot | undefined>(undefined);
  const selectedIndex = signal<number | null>(null);
  const query = signal("");

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    let lastSelection = "";
    let initializedQuery = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const [serialized, serializedSelection] = await Promise.all([
          api.reflogSnapshot(),
          api.reflogSelectionSnapshot(),
        ]);
        if (!active) return;
        if (serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          const next = JSON.parse(serialized) as ReflogSnapshot;
          state.set(next);
          if (!initializedQuery) {
            initializedQuery = true;
            query.set(next.data.query);
          }
        }
        if (serializedSelection !== lastSelection) {
          lastSelection = serializedSelection;
          selectedIndex.set((JSON.parse(serializedSelection) as SelectionSnapshot).index);
        }
      } catch {
        // The active repository can close while its Reflog page is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 300);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return <Each of={[state()]}>{() => {
    const current = state();
    if (!current || !current.data.loaded) {
      return <View testID="reflog-loading" class="w-full h-full items-center justify-center"><AppText size="secondary" tone="muted">{current?.data.error ?? current?.labels["common.loading"] ?? ""}</AppText></View>;
    }
    const { data, labels } = current;
    const rows = visibleEntries(data.entries, query());
    const visibleSelection = rows.findIndex((entry) => entry.index === selectedIndex());
    const selection = visibleSelection < 0 ? null : { row: visibleSelection };
    const send = (action: string, value = "") => props.api()?.reflogAction(action, value);
    const entryPayload = (entry: ReflogEntry) => JSON.stringify({
      tabId: data.tabId,
      path: data.path,
      index: entry.index,
      sha: entry.sha,
      action: entry.action,
      summary: entry.summary,
      timestamp: entry.timestamp,
    });
    const selectRow = (row: number) => {
      const entry = rows[row];
      if (!entry) return;
      selectedIndex.set(entry.index);
      send("select", entryPayload(entry));
    };
    const emptyKey = data.page.error ? "reflog.loadFailed" : data.entries.length === 0 ? "reflog.empty" : "reflog.noMatches";

    return (
      <View testID="reflog-tsx" class="w-full h-full min-h-0 flex-col">
        <View class="h-8 w-full flex-row items-center gap-2 border-b px-3" style={{ borderColor: color("line") }}>
          <AppText size="body" class="font-semibold">{labels["refs.title"]}</AppText>
          <View class="flex-1" />
          <AppButton small tone="ghost" onPress={() => props.api()?.refsManagerAction("select-tab", data.tabId, "refs")}>
            <AppText size="secondary">{labels["refs.title"]}</AppText>
          </AppButton>
          <AppButton small tone="secondary" selected>
            <AppText size="secondary">{labels["reflog.title"]}</AppText>
          </AppButton>
        </View>
        <View class="w-full flex-row items-center gap-2 border-b px-3 py-2" style={{ borderColor: color("line") }}>
          <AppText size="secondary" tone="muted" class="min-w-0 flex-1">{labels["reflog.hint"]}</AppText>
          <View class="w-45">
            <AppField
              accessibilityLabel={labels["reflog.filterHint"]}
              placeholder={labels["reflog.filterHint"]}
              value={query()}
              onChange={(event) => {
                query.set(event.value);
                send("filter", event.value);
              }}
            />
          </View>
        </View>
        {data.page.error && rows.length > 0 ? <View class="w-full h-8 flex-row items-center gap-2 border-b px-3" style={{ borderColor: color("line") }}>
          <AppText size="secondary" tone="danger" class="min-w-0 flex-1">{data.page.error}</AppText>
          <AppButton small tone="ghost" onPress={() => send("retry")}><AppText size="secondary">{labels["error.retry"]}</AppText></AppButton>
        </View> : null}
        {rows.length === 0
          ? <View class="w-full flex-1 min-h-0 items-center justify-center gap-2">
            <AppText size="secondary" tone={data.page.error ? "danger" : "muted"}>{data.page.error ?? labels[emptyKey]}</AppText>
            {data.page.error ? <AppButton small tone="ghost" onPress={() => send("retry")}><AppText size="secondary">{labels["error.retry"]}</AppText></AppButton> : null}
            {!data.page.error && data.page.hasMore && query() ? <AppButton small tone="ghost" disabled={data.page.loading} onPress={() => send("load-more")}><AppText size="secondary">{labels["reflog.loadMore"]}</AppText></AppButton> : null}
          </View>
          : <NativeDataTable
            columns={[{ key: "entry", title: "", width: 1, minWidth: 1, grow: 1, fixed: true, resizable: false, movable: false, selectable: false }]}
            data={rows}
            rowHeight={36}
            headerHeight={0}
            rowSelectable
            columnSelectable={false}
            selection={selection}
            hasMore={data.page.hasMore}
            loading={data.page.loading}
            loadMoreThreshold={12}
            accessibilityLabel={labels["reflog.hint"]}
            classes={{ root: "w-full flex-1 min-h-0", row: "px-2", rowHover: "bg-accent", rowSelected: "bg-accent", cell: "px-1" }}
            loadingView={<View class="w-full h-8 items-center justify-center"><AppText size="meta" tone="muted">{labels["reflog.loading"]}</AppText></View>}
            onLoadMore={() => send("load-more")}
            onSelectionChange={({ selection: next }) => {
              if (next?.row != null) selectRow(next.row);
            }}
            onRowPress={({ row }) => selectRow(row)}
            onRowActivate={({ row }) => selectRow(row)}
            onContextMenu={({ row, x, y }) => {
              if (row == null || !rows[row]) return;
              const entry = rows[row];
              send("context-menu", JSON.stringify({ ...JSON.parse(entryPayload(entry)), x, y }));
            }}
            renderCell={(cell: DataTableCell) => {
              const entry = rows[cell.row];
              if (!entry) return <View />;
              return (
                <View class="w-full h-9 flex-row items-center gap-2">
                  <AppText size="secondary" tone="muted" class="w-16">{entry.short}</AppText>
                  <AppText size="secondary" tone="accent" class="w-32" numberOfLines={2} textOverflow="ellipsis">{entry.action}</AppText>
                  <AppText class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{entry.summary}</AppText>
                  <AppText size="secondary" tone="muted" class="shrink-0">{entry.date}</AppText>
                  <AppButton small tone="ghost" onPress={() => send("undo", entryPayload(entry))}><AppText size="secondary">{labels["reflog.undo"]}</AppText></AppButton>
                </View>
              );
            }}
          />}
      </View>
    );
  }}</Each>;
}
