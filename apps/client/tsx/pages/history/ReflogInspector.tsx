import { cleanup, effect, signal, Scroll, View } from "nsh";
import { Tree as NativeTree, type TreeEntry, type TreeItem } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface ReflogEntryKey {
  tabId: number;
  path: string;
  index: number;
  sha: string;
  action: string;
  summary: string;
  timestamp: number;
}

interface ReflogFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
}

interface CommitDetails {
  short: string;
  subject: string;
  body: string;
  author: string;
  initials: string;
  authoredAt: string;
  committer: string | null;
  refs: string;
}

interface ReflogInspectorSnapshot {
  labels: Record<string, string>;
  data: {
    status: "empty" | "loading" | "select" | "failed" | "loaded";
    selection: ReflogEntryKey | null;
    details?: CommitDetails;
    files?: ReflogFile[];
    tree?: TreeItem[];
    expanded?: string[];
    fileCountLabel?: string;
    additions?: number;
    deletions?: number;
  };
}

function makeFlatItems(files: ReflogFile[]): TreeItem[] {
  return files.map((file) => ({ id: `file:${file.path}`, label: file.path }));
}

function itemTextTone(status: string, directory: boolean) {
  if (directory) return color("text2");
  if (status === "A") return color("add-fg");
  if (status === "D") return color("del-fg");
  return color("warn");
}

/** TSX Reflog inspector; commit reads and file diffs remain in existing Rust commands. */
export function ReflogInspector(props: { api: () => AppContentRef | undefined }) {
  const state = signal<ReflogInspectorSnapshot | undefined>(undefined);
  const expanded = signal<string[]>([]);
  const flat = signal(false);
  const selected = signal<string | null>(null);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    let lastSelection = "";
    let lastTree = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.reflogInspectorSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as ReflogInspectorSnapshot;
        state.set(next);
        const selectionKey = next.data.selection ? JSON.stringify(next.data.selection) : "";
        const treeKey = JSON.stringify(next.data.tree ?? []);
        if (selectionKey !== lastSelection || treeKey !== lastTree) {
          lastSelection = selectionKey;
          lastTree = treeKey;
          expanded.set(next.data.expanded ?? []);
          selected.set(null);
        }
      } catch {
        // The repository tab can close while its inspector snapshot is being read.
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
    if (!current) return <View class="w-full h-full" />;
    const { data, labels } = current;
    if (data.status !== "loaded" || !data.details || !data.files) {
      const messageKey = data.status === "failed"
        ? "reflog.detailsFailed"
        : data.status === "select"
          ? "reflog.selectEntry"
          : data.status === "empty"
            ? "reflog.empty"
            : "reflog.detailsLoading";
      return (
        <View testID="reflog-inspector-placeholder" class="w-full h-full min-w-0 items-center justify-center px-6">
          <AppText size="secondary" tone="muted" class="text-center">{labels[messageKey]}</AppText>
        </View>
      );
    }

    const details = data.details;
    const files = data.files;
    const allDirectories = data.expanded ?? [];
    const currentExpanded = expanded();
    const fullyExpanded = allDirectories.length > 0 && allDirectories.every((id) => currentExpanded.includes(id));
    const items = flat() ? makeFlatItems(files) : data.tree ?? [];
    const send = (action: string, value = "") => props.api()?.reflogInspectorAction(action, value);
    const entryPayload = data.selection ? { ...data.selection } : undefined;
    const setExpanded = (next: string[]) => {
      expanded.set(next);
    };
    const toggleExpanded = () => setExpanded(fullyExpanded ? [] : allDirectories);
    const renderItem = (entry: TreeEntry) => {
      const directory = entry.folder;
      const file = directory ? undefined : files.find((item) => `file:${item.path}` === entry.id);
      const path = entry.id.replace(/^(file|directory):/, "");
      const payload = entryPayload ? { ...entryPayload, id: entry.id } : undefined;
      return (
        <View
          class="w-full h-7 flex-row items-center gap-1.5 pr-1"
          style={{ paddingLeft: 4 + entry.depth * 12 }}
          onContextMenu={({ pagePosition }) => {
            if (!payload || !pagePosition) return;
            send("context-menu", JSON.stringify({ ...payload, x: pagePosition.x, y: pagePosition.y }));
          }}
        >
          {directory
            ? <View class="group-aria-expanded:rotate-90"><AppIcon name="chev-right" size={metrics.toolbarIconSize} tone="muted" /></View>
            : <View class="w-3 shrink-0" />}
          <AppIcon name={directory ? "folder" : "file"} size={metrics.toolbarIconSize} tone="muted" />
          <AppText
            size="secondary"
            class="min-w-0 flex-1"
            numberOfLines={1}
            textOverflow={directory ? "ellipsis-start" : "ellipsis"}
            style={{ color: itemTextTone(file?.status ?? "", directory) }}
            tooltip={path}
          >{entry.label}</AppText>
          {file ? <>
            <AppText size="meta" class="shrink-0" style={{ color: color("add-fg") }}>+{file.additions}</AppText>
            <AppText size="meta" class="shrink-0" style={{ color: color("del-fg") }}>−{file.deletions}</AppText>
            <AppText size="meta" class="ml-1 w-3 shrink-0 text-center" style={{ color: itemTextTone(file.status, false) }}>{file.status}</AppText>
          </> : null}
        </View>
      );
    };

    return (
      <View testID="reflog-inspector-tsx" class="w-full h-full min-w-0 flex-col" style={{ backgroundColor: color("panel") }}>
        <View class="w-full flex-1 min-h-0 flex-col">
          <View class="w-full h-8 shrink-0 flex-row items-center gap-2 border-b px-2" style={{ borderColor: color("line-soft") }}>
            <AppText size="secondary" tone="secondary" class="min-w-0 flex-1">{data.fileCountLabel}</AppText>
            <AppText size="meta" class="shrink-0" style={{ color: color("add-fg") }}>+{data.additions ?? 0}</AppText>
            <AppText size="meta" class="shrink-0" style={{ color: color("del-fg") }}>−{data.deletions ?? 0}</AppText>
            <AppButton
              small
              tone="ghost"
              class="w-7 px-0"
              accessibilityLabel={labels[fullyExpanded ? "files.collapseAll" : "files.expandAll"]}
              tooltip={labels[fullyExpanded ? "files.collapseAll" : "files.expandAll"]}
              disabled={allDirectories.length === 0 || flat()}
              onPress={toggleExpanded}
            ><AppIcon name={fullyExpanded ? "collapse-all" : "expand-all"} size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
            <AppButton
              small
              tone="ghost"
              class="w-7 px-0"
              accessibilityLabel={labels[flat() ? "changelists.tree" : "changelists.flat"]}
              tooltip={labels[flat() ? "changelists.tree" : "changelists.flat"]}
              onPress={() => flat.set(!flat())}
            ><AppIcon name={flat() ? "unified" : "tree"} size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
          </View>
          {files.length === 0
            ? <View class="w-full flex-1 min-h-0 items-center justify-center"><AppText size="secondary" tone="muted">{labels["files.empty"]}</AppText></View>
            : <NativeTree
              items={items}
              expanded={expanded()}
              selected={selected()}
              onExpandedChange={({ expanded: next }) => setExpanded(next)}
              onSelectedChange={({ selected: id }) => {
                selected.set(id);
                if (!id.startsWith("file:") || !entryPayload) return;
                send("select-file", JSON.stringify({ ...entryPayload, path: id.slice("file:".length) }));
              }}
              accessibilityLabel={data.fileCountLabel}
              class="w-full flex-1 min-h-0"
              itemClass="group h-7 flex-row items-center rounded-sm px-1 hover:bg-accent selected:bg-accent focus-visible:outline focus-visible:outline-ring"
              itemStyle={{ color: color("text"), fontSize: metrics.secondaryFont }}
              listClass="flex-col"
              renderItem={renderItem}
            />}
        </View>
        <View class="w-full shrink-0 flex-col border-t" style={{ height: 232, borderColor: color("line") }}>
          <Scroll class="w-full flex-1 min-h-0" contentClass="w-full flex-col gap-2 px-3 pt-3 pb-2">
            <AppText size="body" class="w-full" numberOfLines={2} textOverflow="ellipsis">{details.subject}</AppText>
            {details.body.trim() ? <AppText size="secondary" tone="secondary" class="w-full">{details.body}</AppText> : null}
            <View class="w-full flex-row items-center gap-2">
              <View class="w-6 h-6 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: color("accent-soft") }}>
                <AppText size="meta" style={{ color: color("accent-2") }}>{details.initials}</AppText>
              </View>
              <View class="min-w-0 flex-1 flex-col">
                <AppText size="secondary" tone="secondary" class="w-full" numberOfLines={1} textOverflow="ellipsis">{details.author}</AppText>
                <AppText size="meta" tone="muted" class="w-full" numberOfLines={1} textOverflow="ellipsis">{details.authoredAt}</AppText>
              </View>
              <AppButton small tone="ghost" accessibilityLabel={labels["files.copySha"]} tooltip={labels["files.copySha"]} onPress={() => send("copy-sha", entryPayload ? JSON.stringify(entryPayload) : "")}>
                <AppIcon name="copy" size={metrics.toolbarIconSize} tone="secondary" />
                <AppText size="meta" tone="secondary">{details.short}</AppText>
              </AppButton>
            </View>
            {details.committer ? <AppText size="meta" tone="muted" class="w-full">{details.committer}</AppText> : null}
            <AppText size="secondary" class="w-full" numberOfLines={2} textOverflow="ellipsis">{labels["files.info.refsInline"]} {details.refs}</AppText>
          </Scroll>
        </View>
      </View>
    );
  }}</Each>;
}
