import { cleanup, effect, signal, View } from "nsh";
import { Tree as NativeTree, type TreeEntry, type TreeItem } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppMenu } from "../../ui/Menu";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface ManagerAction {
  id: string;
  label: string;
  disabled?: boolean;
  destructive?: boolean;
}

interface ManagerNode {
  id: string;
  kind: "group" | "branch" | "remote" | "tag" | "stash" | "worktree";
  label: string;
  value: string;
  note?: string;
  track?: string;
  count?: number;
  current?: boolean;
  remote?: string;
  reference?: string;
  target?: string;
  actions: ManagerAction[];
  children?: ManagerNode[];
}

interface ManagerSnapshot {
  labels: Record<string, string>;
  data: {
    loaded: boolean;
    loading: boolean;
    error: string | null;
    tabId: number;
    selectedTab: "refs" | "reflog";
    compareBase?: string | null;
    branch?: string;
    hasRemotes?: boolean;
    branches?: { name: string; current: boolean; ahead: number; behind: number }[];
    remotes?: { name: string; fetchUrl: string; branches: string[] }[];
    tags?: { name: string; local: boolean; remote: boolean }[];
    stashes?: { reference: string; oid: string; summary: string }[];
    worktrees?: { path: string; name: string; branch?: string }[];
  };
}

function buildRows(snapshot: ManagerSnapshot): ManagerNode[] {
  const { data, labels } = snapshot;
  const rows: ManagerNode[] = [];
  const addGroup = (id: string, key: string, children: ManagerNode[]) => {
    rows.push({ id, kind: "group", label: labels[key] ?? key, value: id, count: children.length, actions: [], children });
  };
  addGroup("group:branches", "sidebar.branches", (data.branches ?? []).map((branch) => ({
    id: `branch:${branch.name}`,
    kind: "branch",
    label: branch.name,
    value: branch.name,
    note: branch.current ? labels["branch.current"] : "",
    track: branch.ahead || branch.behind ? `↑${branch.ahead} ↓${branch.behind}` : "",
    current: branch.current,
    actions: [],
  })));
  addGroup("group:remotes", "sidebar.remotes", (data.remotes ?? []).map((remote) => ({
    id: `remote:${remote.name}`,
    kind: "remote",
    label: remote.name,
    value: remote.name,
    note: remote.fetchUrl,
    target: remote.fetchUrl,
    count: remote.branches.length,
    actions: [],
  })));
  addGroup("group:tags", "sidebar.tags", (data.tags ?? []).filter((tag) => tag.local).map((tag) => ({
    id: `tag:${tag.name}`,
    kind: "tag",
    label: tag.name,
    value: tag.name,
    actions: [],
  })));
  addGroup("group:stashes", "sidebar.stashes", (data.stashes ?? []).map((stash) => ({
    id: `stash:${stash.oid}`,
    kind: "stash",
    label: stash.reference,
    value: stash.oid,
    note: stash.summary,
    reference: stash.reference,
    actions: [],
  })));
  addGroup("group:worktrees", "sidebar.worktrees", (data.worktrees ?? []).map((worktree) => ({
    id: `worktree:${worktree.path}`,
    kind: "worktree",
    label: worktree.name,
    value: worktree.path,
    note: worktree.branch ?? "",
    actions: [],
  })));
  return rows;
}

function rowActions(node: ManagerNode, labels: Record<string, string>, data: ManagerSnapshot["data"]): ManagerAction[] {
  const label = (key: string) => labels[key] ?? key;
  if (node.kind === "branch") {
    const target = `refs/heads/${node.value}`;
    const canCompare = Boolean(data.compareBase) && data.compareBase !== target;
    return [
      { id: "branch-checkout", label: label("branch.checkout"), disabled: node.current },
      { id: "branch-checkout-as-new", label: label("branch.checkoutAsNew") },
      { id: "branch-compare", label: label("menu.openCompare"), disabled: !canCompare },
      { id: "branch-merge", label: label("branch.mergeInto"), disabled: node.current },
      { id: "branch-rename", label: label("branch.rename") },
      { id: "branch-copy", label: label("menu.copyName") },
      { id: "branch-delete", label: label("branch.delete"), disabled: node.current, destructive: true },
    ];
  }
  if (node.kind === "remote") return [
    { id: "remote-edit", label: label("menu.editRemoteUrl") },
    { id: "remote-fetch", label: label("sync.fetch") },
    { id: "remote-copy-url", label: label("menu.copyUrl"), disabled: !node.target },
    { id: "remote-remove", label: label("form.dropRemote"), destructive: true },
  ];
  if (node.kind === "tag") return [
    { id: "tag-push", label: label("menu.pushTag"), disabled: !data.hasRemotes },
    { id: "tag-copy", label: label("menu.copyName") },
    { id: "tag-delete", label: label("form.dropTag"), destructive: true },
  ];
  if (node.kind === "stash") return [
    { id: "stash-apply", label: label("menu.stashApply") },
    { id: "stash-pop", label: label("menu.stashPop") },
    { id: "stash-copy", label: label("menu.copyName") },
    { id: "stash-drop", label: label("form.dropStash"), destructive: true },
  ];
  if (node.kind === "worktree") return [
    { id: "worktree-reveal", label: label("menu.reveal") },
    { id: "worktree-copy", label: label("menu.copyPath") },
  ];
  return [];
}

function treeItems(nodes: ManagerNode[], details: Map<string, ManagerNode>): TreeItem[] {
  return nodes.map((node) => {
    details.set(node.id, node);
    return { id: node.id, label: node.label, children: node.children?.map((child) => {
      details.set(child.id, child);
      return { id: child.id, label: child.label };
    }) };
  });
}

function renderRow(entry: TreeEntry, node: ManagerNode | undefined, labels: Record<string, string>, data: ManagerSnapshot["data"], menu: (node: ManagerNode, action: string) => void) {
  if (!node) return <View class="min-w-0 flex-1" />;
  if (node.kind === "group") {
    return <View class="min-w-0 flex-1 flex-row items-center gap-2" style={{ paddingLeft: entry.depth * 6 }}><AppText size="secondary" tone="secondary" class="font-semibold">{entry.label}</AppText><AppText size="meta" tone="muted">{String(node.count ?? 0)}</AppText></View>;
  }
  const actions = rowActions(node, labels, data);
  return (
    <View class="min-w-0 flex-1 flex-row items-center gap-2 px-2" style={{ paddingLeft: 8 + entry.depth * 6 }}>
      <AppText size="body" tone={node.current ? "branch" : "primary"} class="min-w-0 flex-1">{entry.label}</AppText>
      {node.note ? <AppText size="secondary" tone="muted" class="min-w-0 flex-1">{node.note}</AppText> : null}
      {node.track ? <AppText size="secondary" tone="muted">{node.track}</AppText> : null}
      {node.kind === "remote" ? <AppText size="meta" tone="muted">{String(node.count ?? 0)}</AppText> : null}
      <AppText size="meta" tone="muted">{labels["common.menuHint"] ?? ""}</AppText>
      {actions.length ? <View class="opacity-0 group-hover:opacity-100 focus-within:opacity-100"><AppMenu accessibilityLabel={node.label} items={actions.map((action) => ({ id: action.id, label: action.label, disabled: action.disabled, destructive: action.destructive }))} onSelect={(id) => menu(node, id)} /></View> : null}
    </View>
  );
}

/** TSX owner of the Refs table; Reflog remains routed through its native view until its own migration. */
export function RefsManager(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<ManagerSnapshot | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const serialized = await api.refsManagerSnapshot();
        if (active && serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          snapshot.set(JSON.parse(serialized) as ManagerSnapshot);
        }
      } catch {
        // A closing workspace can invalidate a pending snapshot.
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

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    if (!current || current.data.loading) return <View testID="refs-manager-loading" class="w-full h-full items-center justify-center"><AppText size="secondary" tone="muted">{current?.labels["common.loading"] ?? ""}</AppText></View>;
    const labels = current.labels;
    const data = current.data;
    const send = (action: string, value = "") => props.api()?.refsManagerAction(action, data.tabId, value);
    const groups = buildRows(current);
    const details = new Map<string, ManagerNode>();
    const items = treeItems(groups, details);
    return (
      <View testID="refs-manager-tsx" class="w-full h-full min-h-0 flex-col">
        <View class="h-8 w-full flex-row items-center gap-2 border-b px-3" style={{ borderColor: color("line") }}>
          <AppText size="body" class="font-semibold">{labels["refs.title"]}</AppText>
          <View class="flex-1" />
          {data.selectedTab === "refs" ? <>
            <AppButton small tone="ghost" onPress={() => send("new-branch")}><AppText size="secondary">{labels["form.newBranch"]}</AppText></AppButton>
            <AppButton small tone="ghost" onPress={() => send("new-tag")}><AppText size="secondary">{labels["form.newTag"]}</AppText></AppButton>
            <AppButton small tone="ghost" onPress={() => send("add-remote")}><AppText size="secondary">{labels["form.addRemote"]}</AppText></AppButton>
            <AppButton small tone="ghost" onPress={() => send("new-stash")}><AppText size="secondary">{labels["form.newStash"]}</AppText></AppButton>
          </> : null}
          <AppButton small tone={data.selectedTab === "refs" ? "secondary" : "ghost"} selected={data.selectedTab === "refs"} onPress={() => send("select-tab", "refs")}><AppText size="secondary">{labels["refs.title"]}</AppText></AppButton>
          <AppButton small tone={data.selectedTab === "reflog" ? "secondary" : "ghost"} selected={data.selectedTab === "reflog"} onPress={() => send("select-tab", "reflog")}><AppText size="secondary">{labels["reflog.title"]}</AppText></AppButton>
        </View>
        <NativeTree
          items={items}
          defaultExpanded={groups.map((group) => group.id)}
          accessibilityLabel={labels["refs.title"]}
          class="w-full flex-1 min-h-0"
          listClass="flex-col py-2 px-3"
          itemClass="group h-7 flex-row items-center rounded-sm hover:bg-accent focus-visible:outline focus-visible:outline-ring"
          renderItem={(entry: TreeEntry) => renderRow(entry, details.get(entry.id), labels, data, (node, action) => {
            send("row-action", JSON.stringify({ action, kind: node.kind, value: node.value, reference: node.reference ?? "", remote: node.remote ?? "", target: node.target ?? "", compareBase: data.compareBase ?? "" }));
          })}
        />
      </View>
    );
  }}</Each>;
}
