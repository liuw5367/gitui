import { cleanup, effect, signal, View } from "nsh";
import { Tree as NativeTree, type TreeEntry, type TreeItem } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface CommitFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
}

interface InspectorSnapshot {
  labels: Record<string, string>;
  data: {
    status: "empty" | "loading" | "failed" | "loaded";
    tabId?: number;
    sha?: string;
    short?: string;
    summary?: string;
    body?: string;
    author?: string;
    authorEmail?: string;
    authoredAt?: string;
    committer?: string | null;
    committedAt?: string | null;
    parents?: string[];
    refs?: string[];
    files?: CommitFile[];
    tree?: TreeItem[];
    expanded?: string[];
    selectedPath?: string | null;
    fileCount?: number;
    additions?: number;
    deletions?: number;
    error?: string | null;
  };
}

function statusTone(status: string) {
  return status === "A" ? color("add-fg") : status === "D" ? color("del-fg") : color("warn");
}

function flatItems(files: CommitFile[]): TreeItem[] {
  return files.map((file) => ({ id: `file:${file.path}`, label: file.path }));
}

/** TSX selected commit inspector; the AppKit DiffView remains the file patch surface. */
export function CommitInspector(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<InspectorSnapshot | undefined>(undefined);
  const expanded = signal<string[]>([]);
  const selected = signal<string | null>(null);
  const flat = signal(false);
  let loading = false;
  let active = true;
  let currentSelection = "";

  effect(() => {
    active = true;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.historyInspectorSnapshot();
        if (!active) return;
        const next = JSON.parse(serialized) as InspectorSnapshot;
        snapshot.set(next);
        const selectionKey = `${next.data.tabId ?? ""}:${next.data.sha ?? ""}`;
        if (selectionKey !== currentSelection) {
          currentSelection = selectionKey;
          expanded.set(next.data.expanded ?? []);
          selected.set(next.data.selectedPath ? `file:${next.data.selectedPath}` : null);
        }
      } catch {
        // A repository tab can close while its inspector is refreshing.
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
    if (!current) return <View class="w-full h-full" />;
    const { data, labels } = current;
    const label = (key: string) => labels[key] ?? key;
    const files = data.files ?? [];
    const treeItems = flat() ? flatItems(files) : data.tree ?? [];
    const folders = data.expanded ?? [];
    const fullExpanded = folders.length > 0 && folders.every((folder) => expanded().includes(folder));
    const act = (action: string, value = "") => props.api()?.historyAction(action, value, 0, false);
    const renderItem = (entry: TreeEntry) => {
      const directory = entry.folder;
      const file = directory ? undefined : files.find((item) => `file:${item.path}` === entry.id);
      const path = entry.id.replace(/^(file|directory):/, "");
      return (
        <View
          class="w-full h-7 flex-row items-center gap-1.5 pr-1"
          style={{ paddingLeft: 4 + entry.depth * 12 }}
          onContextMenu={({ pagePosition }) => {
            if (!file || !pagePosition) return;
            props.api()?.historyFileContextMenu(file.path, pagePosition.x, pagePosition.y);
          }}
        >
          {directory ? <View class="group-aria-expanded:rotate-90"><AppIcon name="chev-right" size={metrics.toolbarIconSize} tone="muted" /></View> : <View class="w-3 shrink-0" />}
          <AppIcon name={directory ? "folder" : "file"} size={metrics.toolbarIconSize} tone="muted" />
          <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow={directory ? "ellipsis-start" : "ellipsis"} style={{ color: directory ? color("text2") : statusTone(file?.status ?? "") }} tooltip={path}>{entry.label}</AppText>
          {file ? <>
            <AppText size="meta" class="shrink-0" style={{ color: color("add-fg") }}>+{file.additions}</AppText>
            <AppText size="meta" class="shrink-0" style={{ color: color("del-fg") }}>−{file.deletions}</AppText>
            <AppText size="meta" class="ml-1 w-3 shrink-0 text-center" style={{ color: statusTone(file.status) }}>{file.status}</AppText>
          </> : null}
        </View>
      );
    };

    if (data.status !== "loaded") {
      const message = data.status === "empty" ? label("files.empty") : data.status === "failed" ? (data.error || label("files.infoUnavailable")) : label("files.infoLoading");
      return (
        <View testID="history-inspector-placeholder" class="w-full h-full min-w-0 items-center justify-center px-6" style={{ backgroundColor: color("panel") }}>
          <AppText size="secondary" tone="muted" class="text-center">{message}</AppText>
          {data.status === "failed" ? <AppButton small class="mt-2" onPress={() => act("retry-details")}><AppText size="secondary">{label("error.retry")}</AppText></AppButton> : null}
        </View>
      );
    }

    return (
      <View testID="history-inspector-tsx" class="w-full h-full min-w-0 flex-col" style={{ backgroundColor: color("panel") }}>
        <View class="w-full h-7 shrink-0 flex-row items-center gap-2 border-b px-2" style={{ borderColor: color("line-soft") }}>
          <AppText size="secondary" tone="secondary" class="min-w-0 flex-1">{label("files.changedCount").replace("%{count}", String(data.fileCount ?? files.length))}</AppText>
          <AppText size="meta" style={{ color: color("add-fg") }}>+{data.additions ?? 0}</AppText>
          <AppText size="meta" style={{ color: color("del-fg") }}>−{data.deletions ?? 0}</AppText>
          <AppButton small tone="ghost" class="w-7 px-0" accessibilityLabel={label(fullExpanded ? "files.collapseAll" : "files.expandAll")} tooltip={label(fullExpanded ? "files.collapseAll" : "files.expandAll")} disabled={folders.length === 0 || flat()} onPress={() => expanded.set(fullExpanded ? [] : folders)}>
            <AppIcon name={fullExpanded ? "collapse-all" : "expand-all"} size={metrics.toolbarIconSize} tone="secondary" />
          </AppButton>
          <AppButton small tone="ghost" class="w-7 px-0" accessibilityLabel={label(flat() ? "changelists.tree" : "changelists.flat")} tooltip={label(flat() ? "changelists.tree" : "changelists.flat")} onPress={() => flat.set(!flat())}>
            <AppIcon name={flat() ? "unified" : "tree"} size={metrics.toolbarIconSize} tone="secondary" />
          </AppButton>
        </View>
        {files.length === 0
          ? <View class="w-full flex-1 min-h-0 items-center justify-center"><AppText size="secondary" tone="muted">{label("files.empty")}</AppText></View>
          : <NativeTree
            items={treeItems}
            expanded={expanded()}
            selected={selected()}
            onExpandedChange={({ expanded: next }) => expanded.set(next)}
            onSelectedChange={({ selected: id }) => {
              selected.set(id);
              if (id?.startsWith("file:")) act("select-file", id.slice("file:".length));
            }}
            accessibilityLabel={label("shell.history")}
            class="w-full flex-1 min-h-0"
            itemClass="group h-7 flex-row items-center rounded-sm px-1 hover:bg-accent selected:bg-accent focus-visible:outline focus-visible:outline-ring"
            itemStyle={{ color: color("text"), fontSize: metrics.secondaryFont }}
            listClass="flex-col"
            renderItem={renderItem}
          />}
        <View class="w-full shrink-0 flex-col border-t" style={{ height: metrics.historyInspectorInfoHeight, borderColor: color("line") }}>
          <View class="w-full flex-1 min-h-0 flex-col overflow-hidden px-3 py-2">
            <View class="flex-row items-start gap-2">
              <AppText size="secondary" class="min-w-0 flex-1 font-semibold" numberOfLines={2} textOverflow="ellipsis">{data.summary}</AppText>
              <AppButton small tone="ghost" accessibilityLabel={label("files.copySha")} tooltip={label("files.copySha")} onPress={() => act("copy-sha", data.sha ?? "")}><AppText size="meta">{data.short}</AppText></AppButton>
            </View>
            {data.body ? <AppText size="secondary" tone="secondary" class="mt-1 w-full" numberOfLines={3} textOverflow="ellipsis">{data.body}</AppText> : null}
            <AppText size="meta" tone="muted" class="mt-1 w-full" numberOfLines={1} textOverflow="ellipsis">{data.author} &lt;{data.authorEmail}&gt; · {data.authoredAt}</AppText>
            {data.committer && data.committedAt ? <AppText size="meta" tone="muted" class="w-full" numberOfLines={1} textOverflow="ellipsis">{data.committer} · {data.committedAt}</AppText> : null}
            {data.parents?.length ? <AppText size="meta" tone="muted" class="w-full" numberOfLines={1} textOverflow="ellipsis">{label("files.info.parents")}: {data.parents.join(", ")}</AppText> : null}
            <AppText size="meta" tone="muted" class="w-full" numberOfLines={2} textOverflow="ellipsis">{label("files.info.refsInline")}: {data.refs?.join(", ") || "—"}</AppText>
          </View>
        </View>
      </View>
    );
  }}</Each>;
}
