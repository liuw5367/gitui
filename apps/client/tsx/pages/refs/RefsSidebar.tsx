import { cleanup, effect, signal, View } from "nsh";
import { Tree as NativeTree, type TreeItem, type TreeEntry } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppIcon } from "../../ui/Icon";
import { AppMenu } from "../../ui/Menu";
import { AppText } from "../../ui/Text";

interface SidebarAction {
  id: string;
  label: string;
  enabled: boolean;
  value?: string;
}

interface SidebarNode {
  id: string;
  label: string;
  kind: string;
  value: string;
  remote?: string;
  reference?: string;
  secondary?: string;
  target?: string;
  count?: number;
  collapsed?: boolean;
  current?: boolean;
  ahead?: number;
  behind?: number;
  dirty?: boolean;
  initialized?: boolean;
  main?: boolean;
  locked?: boolean;
  prunable?: boolean;
  exists?: boolean;
  open?: boolean;
  remoteOnly?: boolean;
  branchConfigured?: boolean;
  canStage?: boolean;
  status?: string;
  actions: SidebarAction[];
  children?: SidebarNode[];
}

interface SidebarGroup {
  id: string;
  label: string;
  count: number;
  collapsed: boolean;
  items: SidebarNode[];
  actions: SidebarAction[];
}

interface RefsSidebarSnapshot {
  labels: Record<string, string>;
  data: {
    loaded: boolean;
    loading: boolean;
    error: string | null;
    tabId: number;
    branch?: string;
    canRebase?: boolean;
    collapsed?: string[];
    branches?: { name: string; current: boolean; ahead: number; behind: number }[];
    remotes?: { name: string; fetchUrl: string; branches: string[] }[];
    tags?: { name: string; remote: boolean; local: boolean; target?: string }[];
    stashes?: { reference: string; oid: string; summary: string }[];
    submodules?: { path: string; initialized: boolean; dirty: boolean; branch?: string; canStage?: boolean; status?: string }[];
    worktrees?: { path: string; name: string; branch?: string; main: boolean; locked: boolean; prunable: boolean; exists: boolean; dirty: boolean; open?: boolean }[];
    changedPaths?: { path: string; untracked: boolean }[];
    hasRemotes?: boolean;
    hasPrunable?: boolean;
  };
}

function splitRef(name: string, prefix: string, kind: string, extra: Partial<SidebarNode> = {}): SidebarNode[] {
  const segments = name.split("/");
  const roots: SidebarNode[] = [];
  let current = roots;
  let path = "";
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    path = path ? `${path}/${segment}` : segment;
    if (index === segments.length - 1) {
      current.push({
        id: `${prefix}${name}`,
        label: segment,
        kind,
        value: name,
        actions: [],
        ...extra,
      });
    } else {
      const id = `${prefix}${path}`;
      let folder = current.find((node) => node.id === id);
      if (!folder) {
        folder = { id, label: segment, kind: "folder", value: path, actions: [], children: [] };
        current.push(folder);
      }
      current = folder.children ?? (folder.children = []);
    }
  }
  return roots;
}

function mergeNodes(target: SidebarNode[], additions: SidebarNode[]) {
  for (const addition of additions) {
    const existing = target.find((node) => node.id === addition.id);
    if (!existing) {
      target.push(addition);
      continue;
    }
    if (existing.children && addition.children) mergeNodes(existing.children, addition.children);
    else if (addition.children) {
      existing.children = addition.children;
      if (addition.kind !== "folder") Object.assign(existing, addition, { children: existing.children });
    } else if (existing.children) {
      Object.assign(existing, addition, { children: existing.children });
    } else Object.assign(existing, addition);
  }
}

function compareNodes(left: SidebarNode, right: SidebarNode) {
  const folderOrder = Number(left.kind !== "folder") - Number(right.kind !== "folder");
  return folderOrder || left.label.toLocaleLowerCase().localeCompare(right.label.toLocaleLowerCase()) || left.label.localeCompare(right.label);
}

function buildGroups(snapshot: RefsSidebarSnapshot): SidebarGroup[] {
  const data = snapshot.data;
  const labels = snapshot.labels;
  const collapsed = new Set(data.collapsed ?? []);
  const groups: SidebarGroup[] = [];
  const addGroup = (id: string, titleKey: string, items: SidebarNode[], actions: SidebarAction[] = [], count = items.length) => {
    items.sort(compareNodes);
    const isCollapsed = collapsed.has(id);
    groups.push({
      id,
      label: labels[titleKey] ?? titleKey,
      count,
      collapsed: isCollapsed,
      items,
      actions: [
        ...actions,
        { id: "toggle-fold", label: (labels[isCollapsed ? "sidebar.expandGroup" : "sidebar.collapseGroup"] ?? "" ).replace("%{group}", labels[titleKey] ?? titleKey), enabled: true, value: id },
      ],
    });
  };

  const branches: SidebarNode[] = [];
  for (const branch of data.branches ?? []) {
    mergeNodes(branches, splitRef(branch.name, "branch-prefix:", "branch", { current: branch.current, ahead: branch.ahead, behind: branch.behind }));
  }
  addGroup("group:branches", "sidebar.branches", branches, [{ id: "new-branch", label: labels["form.newBranch"], enabled: true }], data.branches?.length ?? 0);

  const remotes: SidebarNode[] = [];
  for (const remote of data.remotes ?? []) {
    const children: SidebarNode[] = [];
    for (const branch of remote.branches) {
      mergeNodes(children, splitRef(branch, `remote-prefix:${remote.name}:`, "remote-branch", { remote: remote.name }));
    }
    remotes.push({
      id: `remote:${remote.name}`,
      label: remote.name,
      kind: "remote",
      value: remote.name,
      target: remote.fetchUrl,
      count: remote.branches.length,
      collapsed: collapsed.has(`remote:${remote.name}`),
      actions: [],
      children: children.sort(compareNodes),
    });
  }
  addGroup("group:remotes", "sidebar.remotes", remotes, [{ id: "add-remote", label: labels["remote.addRemote"], enabled: true }], data.remotes?.length ?? 0);

  addGroup("group:tags", "sidebar.tags", (data.tags ?? []).map((tag) => ({
    id: `tag:${tag.name}`,
    label: tag.name,
    kind: "tag",
    value: tag.name,
    remoteOnly: !tag.local,
    actions: [],
  })), [{ id: "new-tag", label: labels["tag.newTag"], enabled: true }]);

  addGroup("group:stashes", "sidebar.stashes", (data.stashes ?? []).map((stash) => ({
    id: `stash:${stash.oid}`,
    label: stash.summary,
    kind: "stash",
    value: stash.oid,
    reference: stash.reference,
    actions: [],
  })), [
    { id: "stash-changes", label: labels["stash.stashChanges"], enabled: (data.changedPaths?.length ?? 0) > 0 },
    { id: "stash-selected", label: labels["stash.stashSelectedFiles"], enabled: (data.changedPaths?.length ?? 0) > 0 },
  ]);

  addGroup("group:submodules", "sidebar.submodules", (data.submodules ?? []).map((module) => ({
    id: `submodule:${module.path}`,
    label: module.path,
    kind: "submodule",
    value: module.path,
    dirty: module.dirty,
    initialized: module.initialized,
    branchConfigured: Boolean(module.branch),
    status: module.status,
    canStage: module.canStage,
    actions: [],
  })), [{ id: "update-all-submodules", label: labels["submodule.updateAll"], enabled: (data.submodules?.length ?? 0) > 0 }]);

  addGroup("group:worktrees", "sidebar.worktrees", (data.worktrees ?? []).map((worktree) => ({
    id: `worktree:${worktree.path}`,
    label: worktree.name,
    kind: "worktree",
    value: worktree.path,
    dirty: worktree.dirty,
    secondary: worktree.branch ?? labels["worktree.detached"],
    main: worktree.main,
    locked: worktree.locked,
    prunable: worktree.prunable,
    exists: worktree.exists,
    actions: [],
    open: worktree.open,
  })), [
    { id: "new-worktree", label: labels["worktree.new"], enabled: true },
    { id: "prune-worktrees", label: labels["worktree.prune"], enabled: data.hasPrunable ?? false },
  ]);
  for (const group of groups) {
    if (group.items.length === 0) {
      group.items.push({
        id: `empty:${group.id}`,
        label: labels["sidebar.empty"],
        kind: "empty",
        value: "",
        actions: [],
      });
    }
    sortNodes(group.items);
  }
  return groups;
}

function sortNodes(nodes: SidebarNode[]) {
  nodes.sort(compareNodes);
  for (const node of nodes) if (node.children) sortNodes(node.children);
}

function treeItems(nodes: SidebarNode[], details: Map<string, SidebarNode>): TreeItem[] {
  return nodes.map((node) => {
    details.set(node.id, node);
    return {
      id: node.id,
      label: node.label,
      disabled: node.kind === "empty",
      children: node.children?.length ? treeItems(node.children, details) : undefined,
    };
  });
}

function expandableIds(nodes: SidebarNode[]): string[] {
  return nodes.flatMap((node) => node.children?.length ? [node.id, ...expandableIds(node.children)] : []);
}

function groupNodes(groups: SidebarGroup[]): SidebarNode[] {
  return groups.map((group) => ({
    id: group.id,
    label: group.label,
    kind: "group",
    value: group.id,
    count: group.count,
    collapsed: group.collapsed,
    actions: group.actions,
    children: group.items,
  }));
}

function rowActions(node: SidebarNode, labels: Record<string, string>, data: RefsSidebarSnapshot["data"]) {
  const title = (key: string, value = "") => (labels[key] ?? key).replace("%{name}", value);
  const actions = node.kind === "folder" ? [
    { id: "toggle-fold", label: labels[(data.collapsed ?? []).includes(node.id) ? "sidebar.expandGroup" : "sidebar.collapseGroup"]?.replace("%{group}", node.label) ?? node.label, disabled: false },
    { id: "folder-expand-descendants", label: labels["sidebar.expandAllDescendants"] ?? "", disabled: !node.children?.length },
    { id: "folder-collapse-descendants", label: labels["sidebar.collapseAllDescendants"] ?? "", disabled: !node.children?.length },
  ] : node.kind === "branch" ? [
    { id: "branch-checkout", label: title("branch.menuCheckout"), disabled: node.current },
    { id: "branch-new-from", label: title("branch.newFrom", node.value) },
    { id: "branch-compare", label: title("branch.compareCurrent"), disabled: node.current || !data.branch },
    { id: "branch-merge", label: title("branch.mergeNamedIntoCurrent", node.value), disabled: node.current },
    { id: "branch-rebase", label: title("branch.rebaseCurrentOnto", node.value), disabled: node.current || !data.branch || !data.canRebase },
    { id: "branch-new-tag", label: title("branch.newTag") },
    { id: "branch-rename", label: title("branch.rename") },
    { id: "branch-delete", label: title("branch.deleteMenu"), disabled: node.current },
    { id: "branch-push", label: title("branch.pushBranch", node.value), disabled: !data.hasRemotes },
    { id: "branch-copy", label: title("branch.copyName") },
  ] : node.kind === "remote-branch" ? [
    { id: "remote-checkout", label: title("remote.checkoutAsNew") },
    { id: "remote-compare", label: title("remote.compareCurrent"), disabled: !data.branch },
    { id: "remote-merge", label: title("remote.mergeInto"), disabled: !data.canRebase },
    { id: "remote-rebase", label: title("remote.rebaseCurrent"), disabled: !data.canRebase || !data.branch },
    { id: "remote-pull", label: title("remote.pullIntoCurrent"), disabled: !data.canRebase },
    { id: "remote-delete", label: title("remote.deleteBranch") },
    { id: "remote-copy", label: title("remote.copyName") },
  ] : node.kind === "tag" ? [
    { id: "tag-push", label: title("tag.pushTag"), disabled: node.remoteOnly || !data.hasRemotes },
    { id: "tag-delete", label: title("tag.deleteTag") },
    { id: "tag-copy", label: title("tag.copyName") },
  ] : node.kind === "stash" ? [
    { id: "stash-changes", label: title("stash.stashChanges"), disabled: !(data.changedPaths?.length) },
    { id: "stash-selected", label: title("stash.stashSelectedFiles"), disabled: !(data.changedPaths?.length) },
    { id: "stash-show", label: title("stash.showDiff") },
    { id: "stash-apply", label: title("stash.apply") },
    { id: "stash-pop", label: title("stash.pop") },
    { id: "stash-drop", label: title("stash.drop") },
    { id: "stash-copy", label: title("stash.copyName") },
  ] : node.kind === "submodule" ? [
    { id: "submodule-open", label: title("submodule.open"), disabled: !node.initialized },
    { id: "submodule-update", label: title("submodule.update") },
    { id: "submodule-update-latest", label: title("submodule.updateLatest"), disabled: !node.branchConfigured },
    { id: "submodule-sync", label: title("submodule.syncUrl") },
    { id: "submodule-stage", label: title("submodule.stageChange"), disabled: !node.initialized || !node.canStage },
    { id: "submodule-remove", label: title("submodule.remove") },
    { id: "submodule-copy", label: title("submodule.copyPath") },
  ] : node.kind === "worktree" ? [
    { id: "worktree-open", label: title("worktree.openNewWindow"), disabled: !node.exists || node.prunable },
    { id: "worktree-new", label: title("worktree.new") },
    { id: "worktree-remove", label: title("worktree.remove"), disabled: !node.exists || node.main || node.prunable || node.locked || node.dirty || node.open },
    { id: "worktree-prune", label: title("worktree.prune"), disabled: !data.hasPrunable },
    { id: "worktree-reveal", label: title("menu.reveal"), disabled: !node.exists },
    { id: "worktree-copy", label: title("menu.copyPath") },
  ] : node.kind === "remote" ? [
    { id: "remote-fetch", label: title("remote.fetch") },
    { id: "remote-edit", label: title("remote.editUrl") },
    { id: "remote-copy", label: title("remote.copyName") },
    { id: "remote-copy-url", label: title("remote.copyUrl"), disabled: !node.target },
    { id: "remote-remove", label: title("remote.remove") },
  ] : [];
  if (node.children?.length && (node.kind === "branch" || node.kind === "remote-branch")) {
    const collapsed = (data.collapsed ?? []).includes(node.id);
    actions.push(
      { id: "toggle-fold", label: (labels[collapsed ? "sidebar.expandGroup" : "sidebar.collapseGroup"] ?? "").replace("%{group}", node.label), disabled: false },
      { id: "folder-expand-descendants", label: labels["sidebar.expandAllDescendants"] ?? "", disabled: false },
      { id: "folder-collapse-descendants", label: labels["sidebar.collapseAllDescendants"] ?? "", disabled: false },
    );
  }
  return actions;
}

function expandableDescendants(node: SidebarNode): string[] {
  return (node.children ?? []).flatMap((child) => child.children?.length ? [child.id, ...expandableDescendants(child)] : []);
}

function renderSidebarItem(entry: TreeEntry, details: Map<string, SidebarNode>, labels: Record<string, string>, data: RefsSidebarSnapshot["data"], sendAction: (action: string, value?: string) => void) {
  const node = details.get(entry.id);
  if (!node) return <View class="min-w-0 flex-1" />;
  if (node.kind === "empty") return <View class="min-w-0 flex-1" style={{ paddingLeft: 6 + entry.depth * 12 }}><AppText size="meta" tone="muted">{node.label}</AppText></View>;
  const title = (key: string, value = "") => (labels[key] ?? key).replace("%{name}", value).replace("%{group}", value);
  const icon = node.kind === "remote" ? "globe" : node.kind === "branch" || node.kind === "remote-branch" ? "branch" : node.kind === "tag" ? "tag" : node.kind === "stash" ? "stash" : node.kind === "submodule" || node.kind === "worktree" || node.kind === "folder" ? "folder" : "file";
  const isCollapsed = node.kind === "folder" ? (data.collapsed ?? []).includes(node.id) : node.collapsed;
  const badge = node.current ? title("branch.current") : node.ahead || node.behind ? `↑${node.ahead ?? 0} ↓${node.behind ?? 0}` : node.dirty ? "•" : "";
  if (node.kind === "group") {
    return (
      <View class="min-w-0 flex-1 flex-row items-center gap-2" style={{ paddingLeft: 6 + entry.depth * 12 }}>
        {entry.folder
          ? <AppIcon name={isCollapsed ? "chev-right" : "chev-down"} size={12} tone="muted" />
          : <AppText size="meta" tone="muted">•</AppText>}
        <AppText size="secondary" class="min-w-0 flex-1 font-semibold">{entry.label}</AppText>
        <AppText size="meta" tone="muted">{String(node.count ?? 0)}</AppText>
        {node.actions.length ? <View class="opacity-0 group-hover:opacity-100 focus-within:opacity-100"><AppMenu accessibilityLabel={entry.label} items={node.actions.map((action) => ({ id: action.id, label: action.label, disabled: !action.enabled }))} onSelect={(id) => {
          const action = node.actions.find((candidate) => candidate.id === id);
          if (id === "toggle-fold") sendAction("toggle-fold", node.value);
          else if (id === "folder-expand-descendants" || id === "folder-collapse-descendants") {
            const known = expandableDescendants(node);
            const collapsed = new Set(data.collapsed ?? []);
            const expanded = known.filter((key) => id === "folder-expand-descendants" || !collapsed.has(key));
            sendAction("set-expanded", JSON.stringify({ known, expanded }));
          } else if (action) sendAction(id, action.value);
        }} /></View> : null}
      </View>
    );
  }
  const actions = rowActions(node, labels, data);
  return (
    <View class="min-w-0 flex-1 flex-row items-center gap-2" style={{ paddingLeft: 6 + entry.depth * 12 }}>
      {entry.folder ? <AppIcon name={isCollapsed ? "chev-right" : "chev-down"} size={12} tone="muted" /> : null}
      <AppIcon name={icon} size={12} tone={node.current ? "branch" : "muted"} />
      <AppText size="secondary" tone={node.current ? "branch" : "primary"} class="min-w-0 flex-1">{entry.label}</AppText>
      {node.secondary ? <AppText size="meta" tone="muted">{node.secondary}</AppText> : null}
      {node.status ? <AppText size="meta" tone={node.status === "uninitialized" ? "muted" : node.status === "clean" ? "success" : "warning"}>{labels[`submodule.${node.status}`] ?? node.status}</AppText> : null}
      {badge ? <AppText size="meta" tone="muted">{badge}</AppText> : null}
      {node.kind === "remote" ? <AppText size="meta" tone="muted">{String(node.count ?? 0)}</AppText> : null}
      {actions.length ? <View class="opacity-0 group-hover:opacity-100 focus-within:opacity-100"><AppMenu accessibilityLabel={entry.label} items={actions} onSelect={(action) => {
        if (action === "toggle-fold") sendAction("toggle-fold", node.id);
        else if (action === "folder-expand-descendants" || action === "folder-collapse-descendants") {
          const known = expandableDescendants(node);
          const collapsed = new Set(data.collapsed ?? []);
          const expanded = known.filter((key) => action === "folder-expand-descendants" || !collapsed.has(key));
          sendAction("set-expanded", JSON.stringify({ known, expanded }));
        } else sendAction("item-action", JSON.stringify({ action, kind: node.kind, value: node.value, reference: node.reference ?? "", remote: node.remote ?? "", target: node.target ?? "" }));
      }} /></View> : null}
    </View>
  );
}

/** Native virtualized ref tree with the existing per-repository fold keys and command bridge. */
export function RefsSidebar(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<RefsSidebarSnapshot | undefined>(undefined);
  const selected = signal<string | null>(null);
  const activeTabId = signal(0);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const serialized = await api.refsSidebarSnapshot();
        if (active && serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          snapshot.set(JSON.parse(serialized) as RefsSidebarSnapshot);
        }
      } catch {
        // A closing workspace may invalidate this snapshot.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 500);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current || current.data.loading) {
          return <View testID="refs-sidebar-loading" class="w-full flex-1 items-center justify-center"><AppText size="meta" tone="muted">{current?.labels["common.loading"] ?? ""}</AppText></View>;
        }
        if (!current.data.loaded || current.data.error) return <View class="w-full flex-1" />;
        if (activeTabId() !== current.data.tabId) {
          activeTabId.set(current.data.tabId);
          selected.set(null);
        }
        const roots = groupNodes(buildGroups(current));
        const details = new Map<string, SidebarNode>();
        const items = treeItems(roots, details);
        const known = expandableIds(roots);
        const collapsed = new Set(current.data.collapsed ?? []);
        const expanded = known.filter((id) => !collapsed.has(id));
        const sendAction = (action: string, value = "") => props.api()?.refsSidebarAction(action, current.data.tabId, value);
        return (
          <View testID="refs-sidebar-tsx" class="w-full h-full min-h-0 min-w-0 flex-col px-1 pb-2">
            <NativeTree
              items={items}
              expanded={expanded}
              selected={selected()}
              onExpandedChange={({ expanded: next }) => sendAction("set-expanded", JSON.stringify({ expanded: next, known }))}
              onSelectedChange={({ selected: id }) => {
                selected.set(id);
                const node = details.get(id);
                if (node) sendAction("select", JSON.stringify({ kind: node.kind, value: node.value, remote: node.remote ?? "" }));
              }}
              onAction={({ id }) => {
                const node = details.get(id);
                if (node) sendAction("activate", JSON.stringify({ kind: node.kind, value: node.value, remote: node.remote ?? "" }));
              }}
              accessibilityLabel={current.labels["sidebar.branches"]}
              class="w-full flex-1 min-h-0"
              itemClass="group h-7 flex-row items-center rounded-sm px-2 hover:bg-accent selected:bg-accent focus-visible:outline focus-visible:outline-ring"
              listClass="flex-col"
              renderItem={(entry: TreeEntry) => renderSidebarItem(entry, details, current.labels, current.data, sendAction)}
            />
          </View>
        );
      }}
    </Each>
  );
}
