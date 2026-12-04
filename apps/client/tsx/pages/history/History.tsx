import { cleanup, effect, Scroll, signal, View } from "nsh";
import { Checkbox, DataTable, Input, type DataTableCell, type DataTablePress, type InputRef } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppDialog } from "../../ui/Dialog";
import { AppIcon } from "../../ui/Icon";
import { AppSelect } from "../../ui/Select";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";
import { CommitGraph, type CommitGraphRow } from "./CommitGraph";

interface HistoryRow {
  index: number;
  sha: string;
  short: string;
  summary: string;
  author: string;
  authorEmail: string;
  date: string;
  refs: string[];
  branches: string[];
  graph: CommitGraphRow;
}

interface FilterDraft {
  references: string[];
  authors: string[];
  when: string;
  since: string;
  until: string;
  path: string;
  message: string;
}

interface CompareDraft {
  base: string | null;
  target: string | null;
  threeDot: boolean;
  worktree: boolean;
}

interface HistorySnapshot {
  labels: Record<string, string>;
  data: {
    tabId: number;
    loading: boolean;
    rowCount: number;
    total: number;
    query: string;
    selectedSha: string | null;
    selectedRow: number | null;
    scrollRequest: number | null;
    focusQueryRequest: boolean;
    multiSelection: string[] | null;
    compareIndices: number[];
    compareSelected: string[];
    compareMode: boolean;
    comparing: boolean;
    compareBase: string | null;
    compareTarget: string | null;
    compareThreeDot: boolean;
    compareWorktree: boolean;
    compareRefsOpen: boolean;
    compareRefsDraft: CompareDraft;
    refs: { label: string; value: string; kind: string }[];
    authors: { name: string; email: string }[];
    filterActive: boolean;
    filterOpen: boolean;
    draft: FilterDraft;
    applied: { references: string[]; authors: string[]; since: string | null; until: string | null; path: string | null; message: string };
    unborn: boolean;
  } | null;
}

interface HistoryRowsSnapshot {
  start: number;
  rows: HistoryRow[];
}

const EMPTY_DRAFT: FilterDraft = { references: [], authors: [], when: "all", since: "", until: "", path: "", message: "" };
const EMPTY_COMPARE: CompareDraft = { base: null, target: null, threeDot: false, worktree: false };
const WINDOW_ROWS = 72;

function draftPayload(draft: FilterDraft) {
  return JSON.stringify(draft);
}

function refsForRow(row: HistoryRow, selected: boolean, compare: boolean, onRef: (reference: string) => void) {
  return (
    <View class="min-w-0 flex-1 flex-row items-center gap-1 overflow-hidden">
      <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis" tone={selected ? "primary" : "secondary"}>{row.summary}</AppText>
      {row.refs.slice(0, 2).map((reference) => (
        <AppButton key={`${row.sha}:${reference}`} small tone="ghost" class="h-5 max-w-28 shrink-0 px-1" tooltip={reference} onPress={() => onRef(reference)}>
          <AppText size="meta" tone={reference.startsWith("tag:") ? "warning" : "branch"} numberOfLines={1} textOverflow="ellipsis">{reference}</AppText>
        </AppButton>
      ))}
      {row.refs.length > 2 ? <AppText size="meta" tone="muted">+{row.refs.length - 2}</AppText> : null}
      {compare ? <AppIcon name="check" size={metrics.toolbarIconSize} tone="accent" /> : null}
    </View>
  );
}

/** TSX History list, filters and compare controls; Git operations stay in HistoryCommands. */
export function History(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<HistorySnapshot | undefined>(undefined);
  const rows = signal<HistoryRow[]>([]);
  const dataStart = signal(0);
  const visibleEnd = signal(WINDOW_ROWS);
  const query = signal("");
  const focusedRow = signal(-1);
  const draft = signal<FilterDraft>(EMPTY_DRAFT);
  const compareDraft = signal<CompareDraft>(EMPTY_COMPARE);
  const filterDialog = signal(false);
  const compareDialog = signal(false);
  const quickDialog = signal<"branches" | "authors" | null>(null);
  const quickSearch = signal("");
  const tableRef = signal<import("nsh/base").DataTableRef | undefined>(undefined);
  const inputRef = signal<InputRef | undefined>(undefined);
  let lastQuery = "";
  let lastTabId = -1;
  let wasFilterOpen = false;
  let wasQuickOpen = false;
  let lastRange = "";

  const send = (action: string, value = "", index = -1, enabled = false) =>
    props.api()?.historyAction(action, value, Math.max(0, index), enabled);

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.historySnapshot();
        if (!active) return;
        const next = JSON.parse(serialized) as HistorySnapshot;
        snapshot.set(next);
        if (!next.data) {
          rows.set([]);
          return;
        }
        if (next.data.tabId !== lastTabId) {
          lastTabId = next.data.tabId;
          query.set(next.data.query);
          focusedRow.set(-1);
          dataStart.set(0);
          visibleEnd.set(WINDOW_ROWS);
          tableRef()?.scrollToRow(0, false);
        } else if (next.data.query !== lastQuery && next.data.query !== query()) {
          query.set(next.data.query);
          focusedRow.set(-1);
        }
        lastQuery = next.data.query;
        if (next.data.focusQueryRequest) {
          inputRef()?.focus();
          api.historyAction("clear-focus-query-request");
        }
        if (next.data.scrollRequest !== null) {
          const target = next.data.scrollRequest;
          const start = Math.max(0, target - 12);
          focusedRow.set(target);
          dataStart.set(start);
          visibleEnd.set(Math.min(next.data.rowCount, start + WINDOW_ROWS + 48));
          tableRef()?.select({ row: target });
          tableRef()?.scrollToRow(target, false);
          lastRange = "";
          api.historyAction("clear-scroll-request");
        }
        if (next.data.filterOpen && !wasFilterOpen) {
          draft.set(next.data.draft);
          filterDialog.set(true);
        }
        wasFilterOpen = next.data.filterOpen;
        if (quickDialog() && !wasQuickOpen) draft.set(next.data.draft);
        wasQuickOpen = quickDialog() !== null;
        if (next.data.compareRefsOpen && !compareDialog()) {
          compareDraft.set(next.data.compareRefsDraft);
          compareDialog.set(true);
        }
        if (!next.data.compareRefsOpen && compareDialog()) compareDialog.set(false);
        if (!next.data.filterOpen && filterDialog()) filterDialog.set(false);

        const start = Math.min(dataStart(), Math.max(0, next.data.rowCount - 1));
        const end = Math.min(Math.max(visibleEnd(), start + WINDOW_ROWS), start + WINDOW_ROWS * 2, next.data.rowCount);
        const rangeKey = `${next.data.tabId}:${next.data.query}:${start}:${end}:${next.data.rowCount}`;
        if (rangeKey !== lastRange || next.data.loading) {
          lastRange = rangeKey;
          const rowJson = await api.historyRows(start, end);
          if (!active) return;
          const page = JSON.parse(rowJson) as HistoryRowsSnapshot;
          dataStart.set(page.start);
          rows.set(page.rows);
        }
      } catch {
        // The active repository may close while the native snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 350);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const data = current?.data;
    if (!current || !data) return <View class="w-full h-full" />;
    const labels = current.labels;
    const label = (key: string) => labels[key] ?? key;
    const allRows = rows();
    const selectedRow = data.selectedRow ?? -1;
    const activeMulti = new Set(data.multiSelection ?? []);
    const compareRefs = new Set(data.compareSelected);
    const quickIsBranch = quickDialog() === "branches";
    const quickChoices = quickIsBranch
      ? data.refs.map((item) => ({ id: item.value, label: item.kind === "remote" ? `${label("filter.remote")} · ${item.label}` : item.label }))
      : data.authors.map((item) => ({ id: item.email, label: `${item.name} <${item.email}>` }));
    const visibleQuickChoices = quickChoices.filter((item) => item.label.toLocaleLowerCase().includes(quickSearch().trim().toLocaleLowerCase()));
    const quickSelection = quickIsBranch ? draft().references : draft().authors;
    const quickSelectedCount = visibleQuickChoices.filter((item) => quickSelection.includes(item.id)).length;
    const rowAt = (rowIndex: number) => allRows[rowIndex - dataStart()];
    const onRowPress = (event: DataTablePress) => {
      const row = rowAt(event.row);
      if (!row) return;
      focusedRow.set(event.row);
      if (data.compareMode) send("toggle-compare", "", row.index);
      else if (event.platform) send("toggle-multi", row.sha);
      else if (event.shift) send("select-range", "", event.row, event.platform);
    };
    const updateDraft = (next: FilterDraft) => {
      draft.set(next);
      send("draft", draftPayload(next));
    };
    const comparePayload = (next: CompareDraft) => JSON.stringify(next);
    const updateCompareDraft = (next: CompareDraft) => {
      compareDraft.set(next);
    };
    const openQuick = (kind: "branches" | "authors") => {
      draft.set(data.draft);
      quickSearch.set("");
      quickDialog.set(kind);
      send("begin-quick-filter", String(data.tabId));
    };
    const showReference = (reference: string) => send("show-reference", reference);

    return (
      <View testID="history-tsx" class="relative w-full h-full min-w-0 min-h-0 flex-col" style={{ backgroundColor: color("content") }}>
        <View class="w-full shrink-0 flex-row items-center gap-1.5 border-b px-2" style={{ height: metrics.historyBarHeight, borderColor: color("line-soft") }}>
          <AppText size="secondary" class="shrink-0 font-semibold">{label("shell.history")}</AppText>
          <AppText size="meta" tone="muted" class="shrink-0">{label("history.commits").replace("%{count}", String(data.total))}</AppText>
          <Input
            ref={(ref) => inputRef.set(ref)}
            accessibilityLabel={label("history.filter")}
            placeholder={label("history.filter")}
            value={query()}
            class="h-6 min-w-20 flex-1 rounded-md border px-2"
            style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }}
            onChange={(event) => { query.set(event.value); focusedRow.set(-1); send("query", event.value); lastRange = ""; tableRef()?.scrollToRow(0, false); }}
          />
          <AppButton small tone={data.applied.references.length ? "secondary" : "ghost"} accessibilityLabel={label("filter.branch")} onPress={() => openQuick("branches")}><AppText size="meta">{data.applied.references.length ? `${label("filter.branch")} · ${data.applied.references.length}` : label("filter.branch")}</AppText><AppIcon name="chev-down" size={11} tone="muted" /></AppButton>
          <AppButton small tone={data.applied.authors.length ? "secondary" : "ghost"} accessibilityLabel={label("filter.author")} onPress={() => openQuick("authors")}><AppText size="meta">{data.applied.authors.length ? `${label("filter.author")} · ${data.applied.authors.length}` : label("filter.author")}</AppText><AppIcon name="chev-down" size={11} tone="muted" /></AppButton>
          <AppButton small tone={data.filterActive ? "secondary" : "ghost"} accessibilityLabel={label("history.filter")} tooltip={label("history.filter")} onPress={() => { send("begin-filter"); send("filter-open", "", -1, true); }}><AppIcon name="filter" size={metrics.toolbarIconSize} tone={data.filterActive ? "accent" : "secondary"} /></AppButton>
          <AppButton small tone={data.comparing ? "secondary" : "ghost"} accessibilityLabel={label("compare.mode")} tooltip={label("compare.mode")} selected={data.compareMode} onPress={() => send("compare-mode", "", -1, !data.compareMode)}><AppIcon name="diff" size={metrics.toolbarIconSize} tone={data.compareMode ? "accent" : "secondary"} /></AppButton>
          <AppButton small tone={data.compareBase || data.compareWorktree ? "secondary" : "ghost"} accessibilityLabel={label("compare.dialogTitle")} tooltip={label("compare.dialogTitle")} onPress={() => { compareDraft.set(data.compareRefsDraft); send("compare-dialog-open"); compareDialog.set(true); }}><AppIcon name="git-compare" size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
        </View>
        <View class="w-full shrink-0 flex-row items-center gap-2 border-b px-2" style={{ height: metrics.historyColumnsHeight, borderColor: color("line-soft") }}>
          <View class="w-16 shrink-0" />
          <AppText size="meta" tone="muted" class="min-w-0 flex-1">{label("history.description")}</AppText>
          <AppText size="meta" tone="muted" class="w-28 shrink-0">{label("history.author")}</AppText>
          <AppText size="meta" tone="muted" class="w-24 shrink-0">{label("history.date")}</AppText>
        </View>
        <View class="w-full min-h-0 flex-1">
          {data.rowCount === 0 && !data.loading
            ? <View class="w-full h-24 items-center justify-center"><AppText size="secondary" tone="muted">{data.total === 0 ? label(data.unborn ? "history.empty" : "history.empty") : label("history.noMatch")}</AppText></View>
            : <DataTable<HistoryRow>
              ref={(ref) => tableRef.set(ref)}
              columns={[{ key: "summary", title: "", width: 800, minWidth: 320, maxWidth: 2200, grow: 1, selectable: false, resizable: false, movable: false }]}
              data={allRows}
              dataStart={dataStart()}
              rowCount={data.rowCount}
              rowHeight={metrics.historyRowHeight}
              headerHeight={0}
              selection={focusedRow() >= 0 ? { row: focusedRow() } : selectedRow >= 0 ? { row: selectedRow } : null}
              selectOnModifierPress={false}
              rowSelectable
              columnSelectable={false}
              accessibilityLabel={label("shell.history")}
              loading={data.loading}
              hasMore={false}
              onVisibleRowsChange={({ range }) => {
                const start = Math.max(0, range.start - 12);
                const end = Math.min(data.rowCount, range.end + 48);
                if (start !== dataStart() || end !== visibleEnd()) {
                  dataStart.set(start);
                  visibleEnd.set(end);
                  lastRange = "";
                }
              }}
              onRowPress={onRowPress}
              onSelectionChange={({ selection }) => {
                if (data.compareMode || selection?.row == null) return;
                const entry = rowAt(selection.row);
                if (entry) {
                  focusedRow.set(selection.row);
                  send("select-row", "", selection.row);
                }
              }}
              onRowActivate={({ row }) => send("show-diff", "", rowAt(row)?.index ?? row)}
              onContextMenu={({ row, x, y }) => {
                const entry = rowAt(row);
                if (entry) props.api()?.historyContextMenu(entry.sha, x, y);
              }}
              renderCell={(cell: DataTableCell) => {
                const entry = rowAt(cell.row);
                if (!entry) return <View class="w-full h-full" />;
                const isSelected = data.selectedSha === entry.sha || activeMulti.has(entry.sha) || focusedRow() === cell.row;
                const inCompare = compareRefs.has(entry.sha);
                return (
                  <View class="group w-full h-full flex-row items-center gap-2 px-2 hover:bg-accent" style={{ backgroundColor: isSelected ? color("sel") : "transparent" }}>
                    <View class="w-16 h-full shrink-0 overflow-hidden"><CommitGraph row={entry.graph} active={isSelected || inCompare} /></View>
                    {refsForRow(entry, isSelected, inCompare, showReference)}
                    <AppText size="secondary" class="w-28 shrink-0" numberOfLines={1} textOverflow="ellipsis" tone="secondary">{entry.author}</AppText>
                    <AppText size="meta" class="w-24 shrink-0" numberOfLines={1} textOverflow="ellipsis" tone="muted">{entry.date}</AppText>
                  </View>
                );
              }}
              empty={<View class="w-full h-20 items-center justify-center"><AppText size="secondary" tone="muted">{label("history.noMatch")}</AppText></View>}
            />}
        </View>
        {data.multiSelection && data.multiSelection.length > 1
          ? <View class="w-full h-9 shrink-0 flex-row items-center gap-2 border-t px-3" style={{ borderColor: color("line-soft"), backgroundColor: color("panel") }}>
          <AppText size="secondary" class="flex-1">{label("time.selected").replace("%{count}", String(data.multiSelection.length))}</AppText>
            <AppButton small onPress={() => send("clear-selection")}><AppText size="secondary">{label("history.clear")}</AppText></AppButton>
          </View> : null}

        {quickDialog() ? <AppDialog title={label(quickIsBranch ? "filter.branch" : "filter.author")} width={380} height={460} dismissable onClose={() => quickDialog.set(null)} closeLabel={label("common.close")} footer={<>
          <AppButton small onPress={() => {
            const key = quickIsBranch ? "references" : "authors";
            updateDraft({ ...draft(), [key]: [] });
            send(quickIsBranch ? "clear-branch-filter" : "clear-author-filter");
            quickDialog.set(null);
          }}><AppText size="secondary">{label("filter.reset")}</AppText></AppButton>
          <AppButton small tone="ghost" onPress={() => quickDialog.set(null)}><AppText size="secondary">{label("common.cancel")}</AppText></AppButton>
          <AppButton small tone="primary" onPress={() => { send("draft", draftPayload(draft())); send("apply-quick-filter"); quickDialog.set(null); }}><AppText size="secondary" tone="inverse">{label("filter.apply")}</AppText></AppButton>
        </>}>
          <View class="w-full h-full flex-col gap-2">
            <Input value={quickSearch()} placeholder={label("filter.search")} class="h-7 shrink-0 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => quickSearch.set(event.value)} />
            <View class="h-7 shrink-0 flex-row items-center gap-2 px-2">
              <Checkbox checked={visibleQuickChoices.length > 0 && quickSelectedCount === visibleQuickChoices.length} accessibilityLabel={label("filter.selectMatches")} onChange={({ checked }) => {
                const key = quickIsBranch ? "references" : "authors";
                const selected = new Set(draft()[key]);
                for (const item of visibleQuickChoices) {
                  if (checked) selected.add(item.id);
                  else selected.delete(item.id);
                }
                updateDraft({ ...draft(), [key]: [...selected] });
              }} />
              <AppText size="secondary" tone="secondary">{label("filter.selectMatches")}</AppText>
            </View>
            <Scroll class="min-h-0 flex-1 rounded-md border" style={{ borderColor: color("line-soft") }} contentClass="flex-col p-1">
              {visibleQuickChoices.map((item) => <View key={item.id} class="h-7 flex-row items-center gap-2 px-2">
                <Checkbox checked={quickSelection.includes(item.id)} onChange={({ checked }) => {
                  const key = quickIsBranch ? "references" : "authors";
                  const values = checked ? [...draft()[key], item.id] : draft()[key].filter((id) => id !== item.id);
                  updateDraft({ ...draft(), [key]: values });
                }} />
                <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{item.label}</AppText>
              </View>)}
              {visibleQuickChoices.length === 0 ? <View class="h-14 items-center justify-center"><AppText size="secondary" tone="muted">{label("filter.noResults")}</AppText></View> : null}
            </Scroll>
          </View>
        </AppDialog> : null}

        {filterDialog() ? <AppDialog title={label("filter.title")} width={440} height={392} dismissable onClose={() => send("filter-open", "", -1, false)} closeLabel={label("common.close")} footer={<>
          <AppButton small tone="ghost" onPress={() => send("filter-open", "", -1, false)}><AppText size="secondary">{label("common.cancel")}</AppText></AppButton>
          <AppButton small onPress={() => { send("clear-filter"); filterDialog.set(false); }}><AppText size="secondary">{label("filter.reset")}</AppText></AppButton>
          <AppButton small tone="primary" onPress={() => { send("draft", draftPayload(draft())); send("apply-filter"); filterDialog.set(false); }}><AppText size="secondary" tone="inverse">{label("filter.apply")}</AppText></AppButton>
        </>}>
          <Scroll class="w-full h-full" contentClass="w-full flex-col gap-3">
            <AppSelect accessibilityLabel={label("filter.whenLabel")} value={draft().when} items={["all", "today", "week", "month", "year", "custom"].map((value) => ({ value, title: label(`filter.when.${value}`) }))} onChange={(event) => updateDraft({ ...draft(), when: event.value ?? "all" })} />
            {draft().when === "custom" ? <View class="flex-row gap-2"><Input value={draft().since} placeholder={label("filter.startDate")} class="h-7 flex-1 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => updateDraft({ ...draft(), since: event.value })} /><Input value={draft().until} placeholder={label("filter.endDate")} class="h-7 flex-1 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => updateDraft({ ...draft(), until: event.value })} /></View> : null}
            <Input value={draft().path} placeholder={label("filter.pathPlaceholder")} class="h-7 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => updateDraft({ ...draft(), path: event.value })} />
            <Input value={draft().message} placeholder={label("filter.messagePlaceholder")} class="h-7 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => updateDraft({ ...draft(), message: event.value })} />
          </Scroll>
        </AppDialog> : null}

        {compareDialog() ? <AppDialog title={label("compare.dialogTitle")} width={560} height={360} dismissable onClose={() => { send("compare-dialog-close"); compareDialog.set(false); }} closeLabel={label("common.close")} footer={<>
          <AppButton small tone="ghost" onPress={() => { updateCompareDraft(EMPTY_COMPARE); }}><AppText size="secondary">{label("compare.clear")}</AppText></AppButton>
          <AppButton small tone="ghost" onPress={() => { const state = compareDraft(); updateCompareDraft({ ...state, base: state.target, target: state.base }); }}><AppText size="secondary">{label("compare.swap")}</AppText></AppButton>
          <AppButton small tone="ghost" onPress={() => { send("compare-dialog-close"); compareDialog.set(false); }}><AppText size="secondary">{label("common.cancel")}</AppText></AppButton>
          <AppButton small tone="primary" onPress={() => { send("apply-compare", comparePayload(compareDraft())); compareDialog.set(false); }}><AppText size="secondary" tone="inverse">{label("compare.done")}</AppText></AppButton>
        </>}>
          <View class="w-full h-full flex-col gap-3">
            <View class="flex-col gap-1"><AppText size="secondary" tone="secondary">{label("compare.base")}</AppText><AppSelect searchable accessibilityLabel={label("compare.base")} value={compareDraft().base ?? ""} items={[{ value: "", title: "—" }, ...data.refs.map((item) => ({ value: item.value, title: item.label }))]} onChange={(event) => updateCompareDraft({ ...compareDraft(), base: event.value || null })} /></View>
            <View class="flex-col gap-1"><AppText size="secondary" tone="secondary">{label("compare.target")}</AppText><AppSelect searchable accessibilityLabel={label("compare.target")} value={compareDraft().target ?? ""} items={[{ value: "", title: "—" }, ...data.refs.map((item) => ({ value: item.value, title: item.label }))]} onChange={(event) => updateCompareDraft({ ...compareDraft(), target: event.value || null })} /></View>
            <View class="flex-row items-center gap-2"><Checkbox checked={compareDraft().threeDot} onChange={({ checked }) => updateCompareDraft({ ...compareDraft(), threeDot: checked })} /><AppText size="secondary">{label("compare.threeDot")}</AppText><Checkbox checked={!compareDraft().threeDot} onChange={() => updateCompareDraft({ ...compareDraft(), threeDot: false })} /><AppText size="secondary">{label("compare.twoDot")}</AppText></View>
            <View class="flex-row items-center gap-2"><Checkbox checked={compareDraft().worktree} onChange={({ checked }) => updateCompareDraft({ ...compareDraft(), worktree: checked })} /><AppText size="secondary">{label("compare.withWorkingTree")}</AppText></View>
          </View>
        </AppDialog> : null}
      </View>
    );
  }}</Each>;
}
