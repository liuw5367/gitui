import { cleanup, effect, Scroll, signal, View } from "nsh";
import { Checkbox, Input, Tree as NativeTree, type MenuButtonItem, type TreeEntry, type TreeItem } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppDialog } from "../../ui/Dialog";
import { AppIcon } from "../../ui/Icon";
import { AppMenu } from "../../ui/Menu";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface ChangeItem {
  path: string;
  status: string;
  additions: number;
  deletions: number;
  staged: boolean;
  partial: boolean;
  untracked: boolean;
  newFile: boolean;
}

interface ChangeGroup {
  id: string;
  name: string | null;
  label: string;
  active: boolean;
  collapsed: boolean;
  count: number;
  items: ChangeItem[];
  tree: TreeItem[];
  expanded: string[];
}

interface ChangelistsSnapshot {
  labels: Record<string, string>;
  data: {
    tabId: number;
    loaded: boolean;
    path: string;
    selectedPath: string | null;
    showTree: boolean;
    groups: ChangeGroup[];
    conflicts: string[];
    total: number;
    staged: number;
    unstaged: number;
    manageOpen: boolean;
    renameTarget: string | null;
    renameValue: string;
  } | null;
}

function format(label: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`%{${key}}`, String(value)), label);
}

function statusTone(status: string) {
  return status === "A" ? color("add-fg") : status === "D" ? color("del-fg") : status === "?" ? color("text2") : color("warn");
}

function filterTree(items: TreeItem[], paths: Set<string>): TreeItem[] {
  return items.flatMap((item) => {
    if (item.id.startsWith("file:")) return paths.has(item.id.slice(5)) ? [item] : [];
    const children = filterTree(item.children ?? [], paths);
    return children.length ? [{ ...item, children }] : [];
  });
}

function flatTree(items: ChangeItem[]): TreeItem[] {
  return items.map((item) => ({ id: `file:${item.path}`, label: item.path }));
}

/** TSX changelist panel. Git and file system mutations remain in ChangesCommands. */
export function Changelists(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<ChangelistsSnapshot | undefined>(undefined);
  const filterOpen = signal(false);
  const filterValue = signal("");
  const treeMode = signal(true);
  const expandedByGroup = signal<Record<string, string[]>>({});
  const selectedByGroup = signal<Record<string, string | null>>({});
  const createName = signal("");
  const renameValue = signal("");
  const draggedPath = signal<string | null>(null);
  const dropTarget = signal<string | null>(null);
  let loaded = false;
  let lastSnapshot = "";
  let lastTreeKey = "";
  let lastTabId: number | undefined;
  let lastSelectedPath: string | null | undefined;
  let lastRenameTarget: string | null = null;

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.changesPanelSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as ChangelistsSnapshot;
        snapshot.set(next);
        if (next.data) {
          const data = next.data;
          const treeKey = JSON.stringify(data.groups.map((group) => [group.id, group.tree]));
          if (!loaded || data.tabId !== lastTabId || treeKey !== lastTreeKey) {
            expandedByGroup.set(Object.fromEntries(data.groups.map((group) => [group.id, group.expanded])));
            selectedByGroup.set(Object.fromEntries(data.groups.map((group) => [group.id, data.selectedPath ? `file:${data.selectedPath}` : null])));
            treeMode.set(data.showTree);
            loaded = true;
            lastTabId = data.tabId;
            lastTreeKey = treeKey;
          }
          if (data.selectedPath !== lastSelectedPath) {
            lastSelectedPath = data.selectedPath;
            selectedByGroup.set(Object.fromEntries(data.groups.map((group) => [group.id, data.selectedPath ? `file:${data.selectedPath}` : null])));
          }
          if (data.renameTarget !== lastRenameTarget) {
            lastRenameTarget = data.renameTarget;
            renameValue.set(data.renameValue);
          }
        }
      } catch {
        // The active repository may close while its snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 250);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const send = (action: string, value = "", second = "", enabled = false) =>
    props.api()?.changesPanelAction(action, value, second, enabled);

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const data = current?.data;
    if (!current || !data) return <View class="w-full h-full" />;
    const labels = current.labels;
    const label = (key: string) => labels[key] ?? key;
    const needle = filterValue().trim().toLocaleLowerCase();
    const allCollapsed = data.groups.length > 0 && data.groups.every((group) => group.collapsed);
    const expandedState = expandedByGroup();
    const selectedState = selectedByGroup();
    const setExpanded = (group: ChangeGroup, next: string[]) => {
      expandedByGroup.set({ ...expandedByGroup(), [group.id]: next });
      send("tree-expanded", group.id, JSON.stringify(next));
    };
    const fileMenu = (file: ChangeItem): MenuButtonItem[] => {
      const moveItems = data.groups.map((target) => ({ id: `move:${target.id}`, label: target.label }));
      const items: MenuButtonItem[] = [
        { id: "stage-file", label: label(file.staged ? "changes.unstage" : "changes.stage") },
        { id: "open-editor", label: label("files.openInEditor") },
        { id: "reveal-path", label: label("files.revealInFinder") },
        { id: "copy-path", label: label("files.copyPath") },
        { id: "move-to", label: label("changelists.moveTo"), items: moveItems },
      ];
      if (!file.staged && !file.untracked) items.push({ id: "discard-file", label: label("changes.revert"), destructive: true });
      if (file.newFile) items.push({ id: "delete-new-file", label: label("changes.deleteFile"), destructive: true });
      return items;
    };
    const runFileMenu = (file: ChangeItem, id: string) => {
      if (id.startsWith("move:")) {
        send("move-file", file.path, id.slice("move:".length));
        return;
      }
      if (id === "stage-file") send("set-stage", file.path, "", !file.staged);
      else send(id, file.path);
    };
    const groupMenu = (group: ChangeGroup): MenuButtonItem[] => {
      const items: MenuButtonItem[] = [
        { id: "set-active", label: label(group.name === null ? "changelists.setActive" : "changelists.setDefault"), disabled: group.active },
        { id: "stage-list", label: label("changes.stageAll") },
        { id: "unstage-list", label: label("changes.unstageAll") },
      ];
      if (group.name !== null) {
        items.push({ id: "rename-list", label: label("changelists.rename") });
        items.push({ id: "delete-list", label: label("changelists.delete"), destructive: true });
      }
      return items;
    };
    const runGroupMenu = (group: ChangeGroup, action: string) => {
      if (action === "stage-list") send("stage-list", group.id, "", true);
      else if (action === "unstage-list") send("stage-list", group.id, "", false);
      else if (action === "rename-list" && group.name !== null) send("open-rename", group.name);
      else if (action === "delete-list" && group.name !== null) send("delete-list", group.name);
      else if (action === "set-active") send("set-active", group.id);
    };

    const renderChangeRow = (group: ChangeGroup, file: ChangeItem, labelText: string, depth = 0, directory = false) => {
      if (directory) {
        const directoryPath = file.path;
        return (
          <View class="group w-full h-7 flex-row items-center gap-1.5 pr-1 hover:bg-accent" style={{ paddingLeft: 4 + depth * 12 }}>
            <View class="group-aria-expanded:rotate-90"><AppIcon name="chev-right" size={metrics.toolbarIconSize} tone="muted" /></View>
            <AppIcon name="folder" size={metrics.toolbarIconSize} tone="muted" />
            <AppText size="secondary" class="min-w-0 flex-1" textOverflow="ellipsis-start" tooltip={directoryPath}>{labelText}</AppText>
            <AppMenu accessibilityLabel={directoryPath} items={[
              { id: "stage-directory", label: label("changes.stageAll") },
              { id: "unstage-directory", label: label("changes.unstageAll") },
            ]} onSelect={(id) => send("stage-directory", directoryPath, group.id, id === "stage-directory")} />
          </View>
        );
      }
      return (
        <View
          class="group w-full h-7 flex-row items-center gap-1.5 pr-1 hover:bg-accent"
          style={{ paddingLeft: 4 + depth * 12 }}
          onPanStart={() => { draggedPath.set(file.path); dropTarget.set(null); }}
          onPanEnd={(event) => {
            const target = dropTarget();
            if (!event.cancelled && target && target !== group.id) send("move-file", file.path, target);
            draggedPath.set(null);
            dropTarget.set(null);
          }}
        >
          <Checkbox
            accessibilityLabel={labelText}
            checked={file.staged}
            indeterminate={file.partial}
            onChange={(event) => send("set-stage", file.path, "", event.checked)}
            class="shrink-0"
            indicatorClass="h-4 w-4 rounded border checked:bg-primary checked:border-primary indeterminate:bg-primary"
            indicatorStyle={{ backgroundColor: color("field"), borderColor: color("field-border") }}
          />
          <AppIcon name="file" size={metrics.toolbarIconSize} tone="muted" />
          <AppButton
            small
            tone="ghost"
            class="min-w-0 flex-1 justify-start overflow-hidden px-1"
            selected={data.selectedPath === file.path}
            tooltip={file.path}
            onPress={() => send("select-file", file.path)}
          >
            <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis" style={{ color: statusTone(file.status) }}>{labelText}</AppText>
          </AppButton>
          <AppText size="meta" class="shrink-0" style={{ color: color("add-fg") }}>+{file.additions}</AppText>
          <AppText size="meta" class="shrink-0" style={{ color: color("del-fg") }}>−{file.deletions}</AppText>
          <AppText size="meta" class="w-3 shrink-0 text-center font-semibold" style={{ color: statusTone(file.status) }}>{file.status}</AppText>
          <AppMenu accessibilityLabel={file.path} items={fileMenu(file)} onSelect={(id) => runFileMenu(file, id)} />
        </View>
      );
    };

    const renameTarget = data.renameTarget;
    const canRename = Boolean(renameTarget && renameValue().trim() && !data.groups.some((group) => group.name === renameValue().trim() && group.name !== renameTarget));
    const selectedPath = data.selectedPath;
    return (
      <View testID="changelists-tsx" class="relative w-full flex-1 min-h-0 flex-col" style={{ backgroundColor: color("content") }}>
        <View class="w-full h-7 shrink-0 flex-row items-center gap-1.5 px-2" style={{ backgroundColor: color("panel2") }}>
          <AppIcon name="branch" size={metrics.toolbarIconSize} tone="secondary" />
          <AppText size="secondary" tone="secondary" class="font-semibold">{label("changelists.title")}</AppText>
          <AppText size="meta" tone="muted">{format(label("changelists.files"), { count: data.total })}</AppText>
          <AppText size="meta" tone="muted">{format(label("changes.summary"), { staged: data.staged, unstaged: data.unstaged })}</AppText>
          <View class="flex-1" />
          <AppButton small tone={treeMode() ? "secondary" : "ghost"} accessibilityLabel={label("changelists.tree")} tooltip={label("changelists.tree")} onPress={() => treeMode.set(true)}><AppIcon name="tree" size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
          <AppButton small tone={!treeMode() ? "secondary" : "ghost"} accessibilityLabel={label("changelists.flat")} tooltip={label("changelists.flat")} onPress={() => treeMode.set(false)}><AppIcon name="unified" size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
          <AppButton small tone="ghost" accessibilityLabel={label(allCollapsed ? "changelists.expandAll" : "changelists.collapseAll")} tooltip={label(allCollapsed ? "changelists.expandAll" : "changelists.collapseAll")} onPress={() => {
            for (const group of data.groups) send("collapse-group", group.id, "", !allCollapsed);
          }}><AppIcon name={allCollapsed ? "expand-all" : "collapse-all"} size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
          <AppButton small tone={filterOpen() ? "secondary" : "ghost"} accessibilityLabel={label("changelists.filter")} tooltip={label("changelists.filter")} onPress={() => filterOpen.set(!filterOpen())}><AppIcon name="filter" size={metrics.toolbarIconSize} tone="secondary" /></AppButton>
        </View>
        {filterOpen() ? <View class="w-full h-9 shrink-0 border-b px-2 py-1" style={{ borderColor: color("line-soft") }}><Input value={filterValue()} placeholder={label("changelists.filter")} class="h-7 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => filterValue.set(event.value)} /></View> : null}
        <Scroll class="w-full flex-1 min-h-0" contentClass="w-full min-h-0 flex-col">
          {data.conflicts.length ? <View class="w-full flex-col">
            <View class="w-full h-6 items-center px-2"><AppText size="secondary" style={{ color: color("danger") }}>{label("conflicts.title")}</AppText></View>
            {data.conflicts.map((path) => <View key={path} class="w-full h-7 flex-row items-center gap-1.5 px-2" style={{ backgroundColor: color("del-bg") }}>
              <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{path}</AppText>
              <AppButton small onPress={() => send("resolve-conflict", path, "ours")}><AppText size="meta">{label("conflicts.ours")}</AppText></AppButton>
              <AppButton small onPress={() => send("resolve-conflict", path, "theirs")}><AppText size="meta">{label("conflicts.theirs")}</AppText></AppButton>
            </View>)}
          </View> : null}
          {data.groups.map((group) => {
            const matching = group.items.filter((file) => !needle || file.path.toLocaleLowerCase().includes(needle));
            const paths = new Set(matching.map((file) => file.path));
            const treeItems = treeMode() ? filterTree(group.tree, paths) : flatTree(matching);
            const selected = selectedState[group.id] ?? (data.selectedPath ? `file:${data.selectedPath}` : null);
            const expanded = expandedState[group.id] ?? group.expanded;
            const labelsById = new Map(group.items.map((file) => [`file:${file.path}`, file]));
            const row = (entry: TreeEntry) => {
              const path = entry.id.replace(/^(file|directory):/, "");
              const file = entry.folder ? undefined : labelsById.get(entry.id);
              const treeFile = file ?? { path, status: "", additions: 0, deletions: 0, staged: false, partial: false, untracked: false, newFile: false };
              if (!file && !entry.folder) return <View class="w-full h-7" />;
              return renderChangeRow(group, treeFile, entry.label, entry.depth, entry.folder);
            };
            return (
              <View key={group.id} class="w-full flex-col" onMouseEnter={() => { if (draggedPath()) dropTarget.set(group.id); }} onMouseLeave={() => { if (dropTarget() === group.id) dropTarget.set(null); }} style={{ backgroundColor: dropTarget() === group.id ? color("accent-soft") : color("content") }}>
                <View class="w-full h-6 flex-row items-center gap-1 px-1">
                  <AppButton small tone="ghost" class="min-w-0 flex-1 justify-start px-1" onPress={() => send("collapse-group", group.id, "", !group.collapsed)}>
                    <AppIcon name={group.collapsed ? "chev-right" : "chev-down"} size={metrics.toolbarIconSize} tone="muted" />
                  <View class="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: group.active ? color("accent-2") : color("text3") }} />
                    <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{group.label}</AppText>
                    <AppText size="meta" tone="muted">{group.count}</AppText>
                  </AppButton>
                  <AppMenu accessibilityLabel={group.label} items={groupMenu(group)} onSelect={(id) => runGroupMenu(group, id)} />
                </View>
                {!group.collapsed ? treeMode() ? <NativeTree
                  items={treeItems}
                  expanded={expanded}
                  selected={selected}
                  onExpandedChange={(event) => setExpanded(group, event.expanded)}
                  onSelectedChange={(event) => {
                    selectedByGroup.set({ ...selectedByGroup(), [group.id]: event.selected });
                    if (event.selected.startsWith("file:")) send("select-file", event.selected.slice(5));
                  }}
                  onAction={(event) => { if (event.id.startsWith("file:")) send("select-file", event.id.slice(5)); }}
                  accessibilityLabel={group.label}
                  class="w-full min-h-0"
                  itemClass="group h-7 flex-row items-center rounded-sm px-1 hover:bg-accent selected:bg-accent focus-visible:outline focus-visible:outline-ring"
                  itemStyle={{ color: color("text"), fontSize: metrics.secondaryFont }}
                  listClass="flex-col"
                  renderItem={row}
                /> : matching.map((file) => renderChangeRow(group, file, file.path)) : null}
              </View>
            );
          })}
        </Scroll>
        <View class="w-full h-6 shrink-0 flex-row items-center gap-1 border-t px-2" style={{ borderColor: color("line-soft") }}>
          <AppText size="meta" tone="muted" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{label("changelists.dragHint")}</AppText>
          <AppButton small tone="ghost" onPress={() => send("manage-open")}><AppText size="meta">{label("changelists.manage")}</AppText></AppButton>
        </View>
        {data.manageOpen ? <View class="absolute bottom-6 right-2 z-20 w-72 flex-col gap-1 rounded-lg border p-2 shadow-lg" style={{ backgroundColor: color("panel"), borderColor: color("line") }}>
          <View class="w-full flex-row items-center"><AppText size="secondary" class="min-w-0 flex-1 font-semibold">{label("changelists.title")}</AppText><AppButton small tone="ghost" accessibilityLabel={label("common.close")} onPress={() => send("set-manage-open", "", "", false)}><AppText>×</AppText></AppButton></View>
          {data.groups.map((group) => <View key={group.id} class="w-full h-8 flex-row items-center gap-1">
            <AppButton small tone={group.active ? "secondary" : "ghost"} class="min-w-0 flex-1 justify-start px-1" onPress={() => send("set-active", group.id)}><AppText size="secondary" numberOfLines={1} textOverflow="ellipsis">{group.label}</AppText></AppButton>
            <AppText size="meta" tone="muted">{group.count}</AppText>
            <AppButton small tone="ghost" disabled={!selectedPath} onPress={() => { if (selectedPath) send("move-file", selectedPath, group.id); }}><AppText size="meta">{label("changelists.moveHere")}</AppText></AppButton>
            {group.name !== null ? <AppMenu accessibilityLabel={group.label} items={[
              { id: "rename", label: label("changelists.renameAction") },
              { id: "delete", label: label("changelists.delete"), destructive: true },
            ]} onSelect={(id) => send(id === "rename" ? "open-rename" : "delete-list", group.name ?? "")} /> : null}
          </View>)}
          <View class="w-full flex-row gap-1 border-t pt-1" style={{ borderColor: color("line-soft") }}>
            <AppButton small tone="ghost" class="flex-1" onPress={() => send("stage-all")}><AppText size="meta">{label("changes.stageAll")}</AppText></AppButton>
            <AppButton small tone="ghost" class="flex-1" onPress={() => send("unstage-all")}><AppText size="meta">{label("changes.unstageAll")}</AppText></AppButton>
          </View>
          <View class="w-full flex-row gap-1 border-t pt-1" style={{ borderColor: color("line-soft") }}>
            <Input value={createName()} placeholder={label("changelists.newName")} class="h-7 min-w-0 flex-1 rounded-md border px-2" style={{ fontSize: metrics.secondaryFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => createName.set(event.value)} onSubmit={() => { const name = createName().trim(); if (name) send("create-list", name); createName.set(""); }} />
            <AppButton small onPress={() => { const name = createName().trim(); if (name) send("create-list", name); createName.set(""); send("set-manage-open", "", "", false); }}><AppText size="meta">{label("changelists.create")}</AppText></AppButton>
          </View>
        </View> : null}
        {renameTarget ? <AppDialog
          title={label("changelists.rename")}
          closeLabel={label("common.close")}
          onClose={() => send("rename-cancel")}
          footer={<>
            <AppButton onPress={() => send("rename-cancel")}><AppText size="secondary">{label("common.cancel")}</AppText></AppButton>
            <AppButton tone="primary" disabled={!canRename} onPress={() => send("rename-submit")}><AppText size="secondary">{label("changelists.renameAction")}</AppText></AppButton>
          </>}
          width={380}
        >
          <Input value={renameValue()} placeholder={label("changelists.newName")} class="w-full rounded-md border px-2" style={{ height: metrics.fieldHeight, fontSize: metrics.bodyFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} onChange={(event) => { renameValue.set(event.value); send("rename-value", event.value); }} onSubmit={() => { if (canRename) send("rename-submit"); }} />
        </AppDialog> : null}
      </View>
    );
  }}</Each>;
}
