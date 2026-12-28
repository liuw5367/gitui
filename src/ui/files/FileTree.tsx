import { fileActions } from "../menu";
import { primaryModifier } from "../../platform";
import { windows, unsupported } from "../../platform";
import * as Storage from "../../settings/storage";
import { MenuTrigger } from "../MenuTrigger";
import { Checkbox } from "nsh/base";
import { Mark, boxStyle, selectionState } from "../Check";
import { Menu, type MenuItem } from "nsh/desktop";
import { run } from "process";
import { Hint } from "../Controls";
import { chinese, t } from "../../settings/i18n";
import { ChangeStats } from "./ChangeStats";
import { fileIcon, statusLabel, statusTitle, statusTone, type FolderSummary } from "./appearance";
import { cleanup, computed, effect, List, signal, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { ViewRef, InputRef, ListRef, Modifiers } from "nsh/types";
import { colors, glyph, layout, transition } from "../../design/theme";
import { searchStyle, Button, Label, ListStatus } from "../Controls";
import { Icon } from "../Icon";
import { useCopy } from "../Copy";
import {
  fileFilters,
  filterGroups,
  hiddenCount,
  toggleScope,
  collapsedIds,
  groupKey,
  rowIdentity as identity,
  rows,
  reviewFiles,
  type Group,
  type Mode,
  type FileTreeState,
  type Row,
} from "./tree";
import type { Change } from "../../git/parse";

// 只将绝对路径作为独立参数传入固定脚本，不拼接文件名到脚本中。
export async function reveal(paths: string[]) {
  if (windows) throw Error(unsupported);
  const script =
    'function run(paths) { ObjC.import("AppKit"); const urls=paths.map(path=>$.NSURL.fileURLWithPath(path)); $.NSWorkspace.sharedWorkspace.activateFileViewerSelectingURLs(urls); }';
  const result = await run("osascript", ["-l", "JavaScript", "-e", script, ...paths], {
    timeoutMs: 10000,
  });
  if (result.code !== 0) throw Error(result.stderr || "Could not reveal in Finder");
}

export function FileTree(p: {
  groups: Group[];
  folderChanges?: Map<string, FolderSummary>;
  changeMode?: { disabled: boolean; toggle: () => void };
  compactSearch?: boolean;
  onReviewOrder?: (files: Change[]) => void;
  requestFocus?: () => number;
  state?: FileTreeState;
  workViews?: Map<string, FileTreeState>;
  select: (file: Change) => void;
  pin?: (file: Change) => void;
  current?: Change | null;
  actions?: (file: Change) => MenuItem[];
  context?: (row: Row, files: Change[]) => MenuItem[];
  pickList?: (files: Change[]) => void;
  moveToList?: (paths: string[], id: string) => void;
  conflictStatus?: (path: string) => string;
  owner?: (path: string) => string | undefined;
  staging?: boolean;
  samePath?: boolean;
  disableCheck?: boolean;
  error?: (message: string) => void;
  gutter?: number;
  rootOnly?: boolean;
  revealCurrent?: boolean;
  revealSequence?: number;
  expandDirectory?: (path: string) => void;
  fileKeys?: string[];
  fileKey?: (row: Row, key: string, mods: Modifiers) => void;
  rootMenu?: () => MenuItem[];
  repositoryTree?: { active: () => boolean; toggle: () => void };
  resetKey?: string;
  checked?: Set<string>;
  mixed?: Set<string>;
  check?: (ids: Set<string>, touched: string[]) => void;
  empty?: string;
  loadError?: string;
  clean?: boolean;
  loading?: boolean;
  root?: string;
}) {
  const copy = useCopy();
  const summaryOf = (row: Row) =>
    !row.file && row.directory ? p.folderChanges?.get(row.directory) : undefined;
  const summaryText = (summary: FolderSummary) =>
    [
      t("Changed files") + " " + summary.count,
      ...summary.kinds.map((kind) => t(statusTitle(kind.status)) + " " + kind.count),
    ].join(" · ");
  const rowTooltip = (row: Row) => {
    const base = row.file?.path ?? row.directory ?? row.title;
    const summary = summaryOf(row);
    return summary ? base + " · " + summaryText(summary) : base;
  };
  // resetKey 表达式会订阅工作台状态；后台刷新只更新数据而键值不变，不能据此清空用户的展开状态。
  const resetKey = signal<string | undefined>(undefined);
  const saved = p.state;
  let offset = saved?.offset ?? 0;
  const pendingOffset = signal<number | undefined>(saved?.offset);
  const mode = signal<Mode>(saved?.mode ?? "Tree");
  let treeFocus: ViewRef | undefined;
  let searchInput: InputRef | undefined;
  const query = signal(saved?.search ?? "");
  const filter = signal(query());
  const finding = signal(false);
  const compact = () => !!p.changeMode || !!p.compactSearch;
  const expandSearch = () => {
    if (compact() && !finding() && !query()) finding.set(true);
    else searchInput?.focus();
  };
  let timer: number | undefined;

  function search(text: string) {
    query.set(text);
    clearTimeout(timer);
    // 只在大型文件树合并连续输入，小列表保持即时反馈。
    if (text && p.groups.some((g) => g.files.length > 2000))
      timer = setTimeout(() => filter.set(text), 120);
    else filter.set(text);
  }
  const rootOnly = signal(
    saved?.rootOnly ?? p.rootOnly ?? (p.resetKey === "work" || p.resetKey === "staging"),
  );
  const closed = signal(saved?.closed ?? new Set<string>());
  const selected = signal(saved?.selected ?? new Set<string>());
  const cursor = signal(saved?.cursor ?? "");
  const anchor = signal(saved?.anchor ?? "");
  const kind = signal("all");
  const filtered = computed(() =>
    kind() === "all" || !p.check ? p.groups : filterGroups(p.groups, kind(), p.checked, p.mixed),
  );
  const hiddenCountNow = computed(() =>
    p.checked?.size && (kind() !== "all" || !!filter().trim())
      ? hiddenCount(filtered(), filter(), p.checked, !!p.staging)
      : 0,
  );
  function clearFilters() {
    kind.set("all");
    search("");
  }
  // 审查顺序遵循当前筛选与目录排序，不受折叠影响。只在有消费者时建立。
  const listByFile = computed(() => {
    const index = new Map<string, Group>();
    for (const group of filtered())
      if (group.listId) for (const f of group.files) index.set(identity(f), group);
    return index;
  });
  const scope = computed(() => {
    const current = p.current;
    if (!current || current.source === "conflict") return null;
    const groups = filtered();
    return groups.some((g) => g.listId) ? (listByFile().get(identity(current)) ?? groups) : groups;
  });
  effect(() => {
    if (!p.onReviewOrder) return;
    const group = scope();
    const files = group
      ? reviewFiles(Array.isArray(group) ? group : [group], mode(), filter())
      : [];
    untracked(() => p.onReviewOrder?.(files));
  });
  const visible = computed(() =>
    rows(filtered(), mode(), filter(), closed(), !!(p.check || p.context), rootOnly(), !p.rootOnly),
  );
  const byId = computed(() => {
    const index = new Map<string, Change>();
    if (p.context)
      for (const group of p.groups) for (const file of group.files) index.set(identity(file), file);
    return index;
  });
  // 刷新沿用列表与滚动位置。清除失效选项，避免旧选择遮住新的预览行。
  effect(() => {
    if (!p.context || p.loading || resetKey() !== p.resetKey) return;
    const old = selected();
    if (!old.size) return;
    const ids = byId();
    const kept = new Set([...old].filter((id) => ids.has(id)));
    if (kept.size !== old.size) {
      selected.set(kept);
      if (!ids.has(anchor())) anchor.set("");
      if (!ids.has(cursor())) cursor.set("");
    }
  });
  let list: ListRef | undefined;
  cleanup(() => {
    clearTimeout(timer);
    list = undefined;
  });

  let sequence = p.revealSequence;
  let revealed = saved?.path ?? "";
  // 两种工作区模式分别恢复视图。历史快照不复用工作区搜索，避免过滤掉新提交。
  function remember() {
    const key = resetKey();
    if (key !== "work" && key !== "staging") return;
    p.workViews?.set(key, {
      mode: mode(),
      rootOnly: rootOnly(),
      closed: closed(),
      search: query(),
      kind: kind(),
      offset,
      selected: selected(),
      cursor: cursor(),
      anchor: anchor(),
    });
  }
  cleanup(remember);
  effect(() => {
    const key = p.resetKey;
    if (key === undefined || key === resetKey()) return;
    untracked(() => {
      remember();
      const view = p.workViews?.get(key);
      offset = view?.offset ?? 0;
      pendingOffset.set(offset);
      finding.set(false);
      revealed = "";
      kind.set(view?.kind ?? "all");
      search(view?.search ?? "");
      mode.set(view?.mode ?? "Tree");
      rootOnly.set(view?.rootOnly ?? p.rootOnly ?? (key === "work" || key === "staging"));
      closed.set(view?.closed ?? new Set());
      selected.set(view?.selected ?? new Set());
      cursor.set(view?.cursor ?? "");
      anchor.set(view?.anchor ?? "");
      resetKey.set(key);
    });
  });
  // 只持久化视图和目录开合。搜索词与选中项留在本次会话；用户开始操作后，迟到的读取作废。
  effect(() => {
    const key = resetKey();
    if (!p.root || !p.workViews || (key !== "work" && key !== "staging")) return;
    const storageKey = "changes.view.v1:" + key + ":" + p.root;
    const original = untracked(() => closed());
    let live = true;
    if (!p.workViews.has(key))
      void Storage.getItem(storageKey)
        .then((raw) => {
          if (
            !live ||
            !raw ||
            closed() !== original ||
            mode() !== "Tree" ||
            query() ||
            p.revealCurrent
          )
            return;
          const view = JSON.parse(raw);
          if (
            !["List", "Tree", "Compact"].includes(view.mode) ||
            typeof view.rootOnly !== "boolean" ||
            !Array.isArray(view.closed) ||
            !view.closed.every((id: unknown) => typeof id === "string")
          )
            return;
          mode.set(view.mode);
          rootOnly.set(view.rootOnly);
          closed.set(new Set<string>(view.closed));
        })
        .catch(() => {});
    cleanup(() => {
      live = false;
    });
  });
  // 仅在用户调整展开或布局时写入，避免每次刷新都序列化同一份状态。
  function persistView() {
    const key = resetKey();
    if (!p.root || !p.workViews || (key !== "work" && key !== "staging")) return;
    void Storage.setItem(
      "changes.view.v1:" + key + ":" + p.root,
      JSON.stringify({ mode: mode(), rootOnly: rootOnly(), closed: [...closed()] }),
    ).catch((error) => p.error?.(String(error)));
  }
  // 文件树完成数据源切换后再定位，避免新展开的目录被重置。
  if (saved)
    cleanup(() =>
      Object.assign(saved, {
        mode: mode(),
        search: query(),
        rootOnly: rootOnly(),
        closed: closed(),
        path: revealed,
        offset,
        cursor: cursor(),
        anchor: anchor(),
        selected: selected(),
      }),
    );
  // 等待异步文件列表就绪。显式定位（例如从编辑器显示文件）优先于上次滚动位置。
  effect(() => {
    const y = pendingOffset();
    if (y === undefined || p.loading || !visible().length || resetKey() !== p.resetKey) return;
    const task = setTimeout(() => {
      pendingOffset.set(undefined);
      list?.scrollToOffset({ offset: y, animated: false });
    }, 0);
    return () => clearTimeout(task);
  });
  effect(() => {
    if (!p.requestFocus?.()) return;
    const task = setTimeout(() => treeFocus?.focus(), 0);
    return () => clearTimeout(task);
  });
  let scrollTimer: number | undefined;
  cleanup(() => clearTimeout(scrollTimer));
  effect(() => {
    if (!p.revealCurrent) {
      revealed = "";
      return;
    }
    if (resetKey() !== p.resetKey) return;
    const path = p.current?.path ?? "";
    if (path === revealed && sequence === p.revealSequence) return;
    sequence = p.revealSequence;
    clearTimeout(scrollTimer);
    if (!path) {
      revealed = "";
      selected.set(new Set());
      cursor.set("");
      anchor.set("");
      return;
    }
    const matches = (file: Change) =>
      p.samePath ? file.path === path : !!p.current && identity(file) === identity(p.current);
    const group = p.groups.find((g) => g.files.some(matches));
    if (!group) return;
    revealed = path;
    if (p.check && !filtered().some((g) => g.files.some((f) => f.path === path))) kind.set("all");
    if (!path.toLowerCase().includes(query().trim().toLowerCase())) search("");
    const groupId = groupKey(group);
    const next = new Set(closed());
    let changed = next.delete(groupId);
    // 默认折叠时集合记录展开的目录，全部展开后则记录折叠的目录。
    for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) {
      const key = groupId + "/" + path.slice(0, i + 1);
      if (next.has(key) === rootOnly()) continue;
      if (rootOnly()) next.add(key);
      else next.delete(key);
      changed = true;
    }
    if (changed) closed.set(next);
    const row = visible().find((item) => item.file && matches(item.file));
    if (!row || (cursor() === row.id && selected().has(row.id))) return;
    pendingOffset.set(undefined);
    selected.set(new Set([row.id]));
    cursor.set(row.id);
    anchor.set(row.id);
    // 等待虚拟列表应用展开后的行，再按最新索引滚动。
    scrollTimer = setTimeout(() => {
      const index = visible().findIndex((item) => item.id === row.id);
      if (index >= 0 && (index <= firstVisible || index >= lastVisible))
        list?.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
    }, 0);
  });
  // 搜索时所有匹配目录临时展开；其余情况按根层默认折叠与关闭集合判断是否已全部展开。
  const allExpanded = () => !!query().trim() || (!rootOnly() && !closed().size);
  function collapse() {
    closed.set(collapsedIds(p.groups, mode()));
  }
  // 多选时各可见行复用同一份过滤结果和拖拽数据，避免每行重新扫描整棵树。
  const chosenFiles = computed(() =>
    selected().size
      ? visible().flatMap((r) => (r.file && selected().has(r.id) ? [r.file] : []))
      : [],
  );
  const dragSelection = computed(() =>
    chosenFiles()
      .filter((f) => f.source !== "conflict")
      .map((f) => f.path),
  );
  function selection(row: Row) {
    return selected().has(row.id) ? chosenFiles() : row.file ? [row.file] : [];
  }
  function rowFiles(row: Row) {
    return row.file ? selection(row) : (row.members ?? []).flatMap((id) => byId().get(id) ?? []);
  }
  function drag(row: Row) {
    if (filter() !== query() || !p.moveToList || (!row.file && !row.directory)) return;
    // 目录成员已经过分组和过滤，折叠状态不应改变移动范围。
    const gituiPaths =
      row.file && selected().has(row.id)
        ? dragSelection()
        : rowFiles(row)
            .filter((f) => f.source !== "conflict")
            .map((f) => f.path);
    return gituiPaths.length ? { gituiPaths } : undefined;
  }
  // 空目标只允许解除未跟踪项的本地归属，不能通过拖拽把已跟踪文件变成未跟踪。
  function target(row: Row) {
    return row.listId ?? (row.root && row.title === "Untracked Files" ? "" : undefined);
  }
  function dropPaths(value: unknown, id: string) {
    const paths = (value as { gituiPaths?: unknown } | null)?.gituiPaths;
    return Array.isArray(paths) && paths.every((path) => typeof path === "string")
      ? paths.filter((path) =>
          id ? p.owner?.(path) !== id : !!p.owner?.(path) && byId().has("untracked:" + path),
        )
      : [];
  }
  const dropTarget = signal<{ id: string; count: number } | null>(null);
  function enterTarget(row: Row, value: unknown) {
    const id = target(row);
    if (id === undefined) return;
    const count = dropPaths(value, id).length;
    if (!count) return;
    dropTarget.set({ id: row.id, count });
    hoverGroup(row);
  }
  function leaveTarget(row: Row) {
    if (dropTarget()?.id !== row.id) return;
    dropTarget.set(null);
    clearTimeout(unfold);
  }
  // 指针离开拖放目标或松开时立即停止滚动，定时器不持有回收后的行组件。
  let unfold: number | undefined,
    edge: number | undefined,
    delta = 0;
  function stopDrag() {
    clearTimeout(unfold);
    clearTimeout(edge);
    delta = 0;
    dropTarget.set(null);
  }
  cleanup(stopDrag);
  function hoverGroup(row: Row) {
    clearTimeout(unfold);
    if (!row.custom || row.open !== false) return;
    const id = row.id;
    unfold = setTimeout(() => {
      if (!p.moveToList || !closed().has(id)) return;
      const next = new Set(closed());
      next.delete(id);
      closed.set(next);
      persistView();
    }, 450);
  }
  function stepEdge() {
    if (!delta || !list || !p.moveToList) return;
    offset = Math.max(0, offset + delta * (layout.fileRow + 2));
    list.scrollToOffset({ offset, animated: false });
    edge = setTimeout(stepEdge, 85);
  }
  function overEdge(e: { y: number; height: number }) {
    const next = e.y < 22 ? -1 : e.y > e.height - 22 ? 1 : 0;
    if (next === delta) return;
    clearTimeout(edge);
    delta = 0;
    delta = next;
    if (next) edge = setTimeout(stepEdge, 200);
  }
  function choose(row: Row, mods: Pick<Modifiers, "platform" | "control" | "shift">) {
    cursor.set(row.id);
    if (!row.file) {
      if (row.open === undefined || (row.root && !row.custom)) return;
      if (!row.open && row.directory) p.expandDirectory?.(row.directory.slice(0, -1));
      const hidden = new Set(closed());
      const inverted = rootOnly() && !!row.directory;
      if (row.open !== inverted) hidden.add(row.id);
      else hidden.delete(row.id);
      transition("control");
      closed.set(hidden);
      persistView();
      return;
    }
    let next = new Set<string>();
    const from = visible().findIndex((r) => r.id === anchor());
    const to = visible().indexOf(row);
    if (mods.shift && from >= 0) {
      for (const r of visible().slice(Math.min(from, to), Math.max(from, to) + 1))
        if (r.file) next.add(r.id);
    } else {
      if (primaryModifier(mods)) next = new Set(selected());
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      anchor.set(row.id);
    }
    selected.set(next);
    if (next.has(row.id)) p.select(row.file);
  }
  let firstVisible = -1,
    lastVisible = -1;
  function move(row: Row, key: string, mods: Modifiers) {
    if (p.pickList && primaryModifier(mods) && mods.shift && key.toLowerCase() === "m") {
      if (filter() === query()) p.pickList(rowFiles(row));
      return;
    }
    p.fileKey?.(row, key, mods);
    const items = visible();
    if (p.check) {
      if (primaryModifier(mods) && key.toLowerCase() === "f") return expandSearch();
      if (primaryModifier(mods) && key.toLowerCase() === "a") {
        const files = items.filter((r) => r.file);
        if (!row.file && files.length) cursor.set(files[0].id);
        selected.set(new Set(files.map((r) => r.id)));
        return;
      }
      if (key === "Escape") {
        clearFilters();
        return;
      }
      if (key === " " || key === "Space") {
        if (!p.disableCheck && filter() === query()) {
          const { next, touched } = toggleScope(
            row,
            items,
            selected(),
            p.checked ?? new Set(),
            p.mixed,
          );
          if (touched.length) p.check(next, touched);
        }
        return;
      }
    }
    if (
      key === "Enter" ||
      (primaryModifier(mods) && key === "ArrowDown") ||
      (!p.check && key === " ")
    ) {
      if (row.file && p.pin && (primaryModifier(mods) || (p.rootOnly && key === "Enter")))
        p.pin(row.file);
      else choose(row, mods);
      return;
    }
    if (primaryModifier(mods) || mods.alt || mods.control) return;
    let i = items.indexOf(row);
    if (key === "ArrowLeft" && !row.open)
      i = items.findIndex((r) => r.id === row.parent && !r.heading);
    else if (
      key === "ArrowDown" ||
      (key === "ArrowRight" && row.open && items[i + 1]?.parent === row.id)
    )
      i++;
    else if (key === "ArrowUp") i--;
    else if (!row.file && ((key === "ArrowRight" && !row.open) || key === "ArrowLeft"))
      return choose(row, mods);
    else return;
    // 纯标题不参与键盘选择，也不作为根层文件的上级。
    const direction = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
    while (items[i]?.heading) i += direction;
    if (!items[i]) return;
    cursor.set(items[i].id);
    if (items[i].file) choose(items[i], mods);
    if (i <= firstVisible || i >= lastVisible)
      list?.scrollToIndex({ index: i, animated: false, viewPosition: i <= firstVisible ? 0 : 1 });
  }
  function mark(row: Row) {
    const ids = row.members ?? [];
    if (ids.some((id) => p.mixed?.has(id))) return "mixed";
    const n = ids.filter((id) => p.checked?.has(id)).length;
    return selectionState(n, ids.length);
  }
  function toggle(row: Row) {
    const next = new Set(p.checked);
    const clear = mark(row) === true;
    for (const id of row.members ?? [])
      if (clear) next.delete(id);
      else next.add(id);
    p.check?.(next, row.members ?? []);
  }
  return (
    <View class="flex-1 gap-1">
      <View class="flex-row items-center">
        <If when={compact() && !finding() && !query()}>
          <View class="flex-1 flex-row items-center">
            <Label
              grow
              bold
              size="meta"
              text={p.changeMode ? t(p.staging ? "Git Staging Area" : "Changelists") : t("Files")}
            />
            <Button compact icon="Search" label="Search files" action={expandSearch} />
          </View>
        </If>
        <If when={!compact() || finding() || !!query()}>
          <View
            class="flex-row flex-1 items-center gap-1 px-1.5 rounded-md"
            style={{ backgroundColor: colors().canvas }}
          >
            <Icon name="Search" size={glyph.small} color={colors().muted} />
            <Input
              ref={(node) => {
                searchInput = node;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  clearFilters();
                  finding.set(false);
                }
              }}
              autoFocus={finding()}
              onBlur={() => {
                if (!query()) finding.set(false);
              }}
              accessibilityLabel="Filter files"
              placeholder={t("Filter files")}
              class="flex-1"
              value={query()}
              onSubmit={() => {
                if (!query().trim()) return;
                clearTimeout(timer);
                filter.set(query());
                const items = visible();
                const name = query().trim().toLowerCase();
                const hit =
                  items.find((r) => r.file?.path.toLowerCase() === name) ??
                  items.find((r) => r.file?.path.split("/").pop()?.toLowerCase() === name) ??
                  items.find((r) => r.file);
                if (!hit) return;
                choose(hit, { platform: false, control: false, shift: false });
                list?.scrollToIndex({
                  index: items.indexOf(hit),
                  animated: false,
                  viewPosition: 0.5,
                });
              }}
              onChange={(e) => search(e.value)}
              style={searchStyle()}
            />
          </View>
        </If>
        <If when={p.changeMode}>
          {(mode) => (
            <Button
              compact
              icon="Layers"
              label={p.staging ? "Changelists" : "Staging"}
              disabled={mode().disabled}
              action={mode().toggle}
            />
          )}
        </If>
        <If when={!!p.check}>
          <MenuTrigger
            small
            icon="Settings2"
            tone={kind() === "all" ? "muted" : "accent"}
            accessibilityLabel="Filter changes"
            hint={chinese() ? "筛选更改" : "Filter changes"}
            items={fileFilters.map(([id, en, zh]) => ({
              id,
              label: chinese() ? zh : en,
              checked: id === kind(),
            }))}
            onSelect={(e) => kind.set(e.id)}
          />
        </If>
        <Button
          label={allExpanded() ? "Collapse all" : "Expand all"}
          icon={allExpanded() ? "Minimize2" : "Maximize2"}
          compact
          action={() => {
            const shouldCollapse = allExpanded();
            search("");
            if (shouldCollapse) {
              if (p.rootOnly) {
                rootOnly.set(true);
                closed.set(new Set());
              } else {
                rootOnly.set(false);
                collapse();
              }
            } else {
              rootOnly.set(false);
              closed.set(new Set());
            }
            persistView();
          }}
        />
        <MenuTrigger
          icon={mode() === "List" ? "List" : mode() === "Tree" ? "FolderTree" : "ListTree"}
          accessibilityLabel="File view"
          items={["List", "Tree", "Compact"].map((id) => ({
            id,
            label: t(id),
            checked: mode() === id,
          }))}
          onSelect={(e) => {
            transition("control");
            if (p.rootOnly) {
              rootOnly.set(true);
              closed.set(new Set());
            }
            mode.set(e.id as Mode);
            persistView();
          }}
        />
        <If when={p.repositoryTree}>
          {(tree) => (
            <Button
              testID="repository-tree-toggle"
              compact
              icon="FolderGit2"
              label={tree().active() ? "Changes" : "Files"}
              selected={tree().active()}
              action={tree().toggle}
            />
          )}
        </If>
      </View>
      <If when={!!p.moveToList && selected().size > 1 && dragSelection().length > 1}>
        <Label
          size="small"
          tone="muted"
          text={
            dragSelection().length +
            (chinese() ? " 个文件已选，可拖到变更列表" : " files selected · Drag to a changelist")
          }
        />
      </If>
      <If when={visible().every((row) => row.count === 0)}>
        <If
          when={p.loading || (p.clean && !query().trim())}
          else={
            <ListStatus
              error={p.loadError}
              filtered={!!query().trim()}
              empty={p.empty ?? "No changes"}
              noMatch="No matching files"
            />
          }
        >
          <View
            class="items-center gap-2 py-5"
            accessibilityLabel={p.loading ? t("Loading…") : t("Working tree clean")}
          >
            <View
              class="items-center justify-center rounded-lg"
              style={{
                width: 32,
                height: 32,
                backgroundColor: p.loading ? colors().chip : colors().addition,
              }}
            >
              <Icon
                name={p.loading ? "RefreshCw" : "CircleCheck"}
                size={18}
                color={p.loading ? colors().muted : colors().positive}
              />
            </View>
            <Label
              text={p.loading ? t("Loading…") : (p.empty ?? t("Working tree clean"))}
              bold
              size="meta"
            />
            <View style={{ height: 16 }}>
              <If when={!p.loading}>
                <Label text={t("No local changes")} tone="muted" size="small" />
              </If>
            </View>
          </View>
        </If>
      </If>
      <If when={!!p.check && (kind() !== "all" || !!hiddenCountNow())}>
        <View class="flex-row items-center gap-1">
          <Label
            grow
            tone="muted"
            size="small"
            text={[
              kind() === "all"
                ? ""
                : fileFilters.find(([id]) => id === kind())?.[chinese() ? 2 : 1],
              hiddenCountNow()
                ? hiddenCountNow() + (chinese() ? " 项已选但隐藏" : " selected but hidden")
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          />
          <Button compact icon="X" label="Clear filters" action={clearFilters} />
        </View>
      </If>
      <View
        class="flex-1"
        // 让列表容器持有键盘焦点，虚拟列表回收行后仍可继续导航。
        focusable
        ref={(node) => {
          treeFocus = node;
        }}
        captureKeys={[
          "left",
          "right",
          "up",
          "down",
          "shift+up",
          "shift+down",
          "space",
          "enter",
          "mod+down",
          ...(p.fileKeys ?? []),
          ...(p.check ? ["mod+a"] : []),
          ...(p.pickList ? ["mod+shift+m"] : []),
        ]}
        onKeyDown={(e) => {
          if (e.isComposing || filter() !== query()) return;
          const items = visible();
          const row =
            items.find((i) => i.id === cursor()) ??
            items.find((i) => i.file && selected().has(i.id));
          if (row) return move(row, e.code === "Space" ? " " : e.key, e.modifiers);
          // 没有光标时，方向键从当前视口开始。不能让 Space 误勾选整个分组。
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            const item = items[Math.max(0, e.key === "ArrowDown" ? firstVisible : lastVisible)];
            if (item?.file) choose(item, e.modifiers);
            else if (item) cursor.set(item.id);
          } else if (items.length && primaryModifier(e.modifiers) && e.key.toLowerCase() === "a")
            move(items[0], e.key, e.modifiers);
        }}
        canDrop={
          p.moveToList
            ? (value) => Array.isArray((value as { gituiPaths?: unknown })?.gituiPaths)
            : undefined
        }
        onDragOver={p.moveToList ? overEdge : undefined}
        onDragLeave={stopDrag}
        onDrop={p.moveToList ? stopDrag : undefined}
      >
        <List
          onViewableItemsChange={({ viewableItems }) => {
            if (!viewableItems.length) return;
            const indices = viewableItems.map((item) => item.index);
            firstVisible = Math.min(...indices);
            lastVisible = Math.max(...indices);
          }}
          onScroll={(e) => {
            if (pendingOffset() === undefined && resetKey() !== "hidden") offset = e.offset.y;
          }}
          class="flex-1"
          style={{ marginRight: -(p.gutter ?? 0) }}
          onContextMenu={
            p.rootMenu ? (e) => void Menu.popup(p.rootMenu!(), e.pagePosition) : undefined
          }
          maintainVisibleContentPosition={{}}
          each={visible()}
          estimatedItemSize={layout.fileRow + 2}
          separator={<View style={{ height: 2 }} />}
          ref={(ref) => {
            list = ref;
          }}
          keyExtractor={(r) => r.id}
        >
          {(row) => (
            <View class="flex-row items-center" style={{ paddingRight: p.gutter }}>
              <If when={p.check && row().listId && !row().members?.length}>
                <View style={{ width: 20 }} />
              </If>
              <If when={p.check && row().members?.length}>
                <TreeCheck
                  state={() => mark(row())}
                  id={row().id}
                  toggle={() => toggle(row())}
                  staging={p.staging}
                  disabled={p.disableCheck || filter() !== query()}
                />
              </If>
              <View
                testID={
                  p.revealCurrent && selected().has(row().id)
                    ? "editor-selected:" + row().file?.path
                    : undefined
                }
                role={row().heading ? undefined : "button"}
                focusable={false}
                accessibilityLabel={row().file?.path ?? row().title}
                tooltip={
                  row().file || row().directory || row().custom ? (
                    <Hint literal label={rowTooltip(row())} />
                  ) : undefined
                }
                class={
                  row().heading
                    ? "flex-1 flex-row items-center gap-1"
                    : "flex-1 flex-row items-center gap-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 data-dragging:opacity-50"
                }
                dragValue={drag(row())}
                dragPreview={
                  drag(row()) ? (
                    <View
                      class="flex-row items-center gap-2 px-2 py-1 rounded-md shadow-lg"
                      style={{
                        backgroundColor: colors().canvas,
                        borderWidth: 1,
                        borderColor: colors().accent,
                      }}
                    >
                      <Icon
                        name={row().directory ? "Folder" : "FileText"}
                        size={14}
                        color={colors().accent}
                      />
                      <Label
                        size="meta"
                        text={
                          (drag(row())?.gituiPaths.length ?? 0) > 1
                            ? String(drag(row())!.gituiPaths.length) + " " + t("Files")
                            : row().title
                        }
                      />
                    </View>
                  ) : undefined
                }
                canDrop={
                  p.moveToList && target(row()) !== undefined
                    ? (value) => dropPaths(value, target(row())!).length > 0
                    : undefined
                }
                onDragEnter={
                  p.moveToList && target(row()) !== undefined
                    ? ({ value }) => enterTarget(row(), value)
                    : undefined
                }
                onDragLeave={
                  p.moveToList && target(row()) !== undefined ? () => leaveTarget(row()) : undefined
                }
                onDrop={
                  p.moveToList && target(row()) !== undefined
                    ? ({ value }) => {
                        stopDrag();
                        const id = target(row());
                        if (id !== undefined) {
                          const paths = dropPaths(value, id);
                          if (paths.length) p.moveToList?.(paths, id);
                        }
                      }
                    : undefined
                }
                style={{
                  height: layout.fileRow,
                  paddingLeft: Math.min(row().depth, 4) * 10 + 3,
                  paddingRight: 4,
                  borderWidth: 1,
                  borderColor: dropTarget()?.id === row().id ? colors().accent : "transparent",
                  backgroundColor:
                    dropTarget()?.id === row().id
                      ? colors().selected
                      : (row().file &&
                            (selected().size
                              ? selected().has(row().id) ||
                                (p.samePath && p.current?.path === row().file!.path)
                              : p.current &&
                                (p.samePath
                                  ? p.current.path === row().file!.path
                                  : identity(p.current) === row().id))) ||
                          (!row().heading && !row().file && cursor() === row().id)
                        ? colors().selected
                        : undefined,
                }}
                onContextMenu={(e) => {
                  if (row().heading || filter() !== query()) return;
                  const file = row().file;
                  const path = file?.path ?? row().directory;
                  const files = rowFiles(row());
                  const actions =
                    p.context?.(row(), files) ??
                    (file && !file.submodule ? (p.actions?.(file) ?? []) : []);
                  if (!actions.length && !path) return;
                  const paths = file
                    ? [...new Set(files.map((f) => f.path))]
                    : path
                      ? [path.slice(0, -1)]
                      : [];
                  const directory = file
                    ? file.path.slice(0, file.path.lastIndexOf("/") + 1)
                    : row().directory;
                  const root = p.root;
                  const absolute = paths.map((item) => root + "/" + item);
                  const copying: MenuItem[] = [];
                  if (paths.length) {
                    copying.push(
                      {
                        label: t("Copy names"),
                        onSelect: () =>
                          void copy(paths.map((item) => item.split("/").pop()).join("\n")),
                      },
                      {
                        label: t("Copy relative paths"),
                        onSelect: () => void copy(paths.join("\n")),
                      },
                    );
                    if (root)
                      copying.push({
                        label: t("Copy absolute paths"),
                        onSelect: () => void copy(absolute.join("\n")),
                      });
                  }
                  void Menu.popup(
                    fileActions(
                      actions,
                      [!!copying.length && { label: t("Copy"), submenu: copying }],
                      [
                        !!root &&
                          !!paths.length &&
                          !windows &&
                          (!p.context || !files.some((f) => f.status === "D")) && {
                            label: t("Reveal in Finder"),
                            onSelect: () =>
                              void reveal(absolute).catch((error) => p.error?.(String(error))),
                          },
                        !!directory && {
                          label: t("Filter Files in Directory"),
                          onSelect: () => search(directory),
                        },
                      ],
                    ),
                    e.pagePosition,
                  ).catch((error) => p.error?.(String(error)));
                }}
                onPress={(e) => {
                  if (row().heading) return;
                  if (e.clickCount === 2 && row().file && p.pin) return p.pin(row().file!);
                  choose(row(), e.modifiers);
                  treeFocus?.focus();
                }}
              >
                <If when={!row().heading}>
                  <Icon
                    name={
                      row().file
                        ? fileIcon(row().file!)
                        : row().root && !row().custom
                          ? "Folder"
                          : row().open === undefined
                            ? "List"
                            : row().open
                              ? "ChevronDown"
                              : "ChevronRight"
                    }
                    size={glyph.file}
                    color={colors().muted}
                  />
                </If>
                <Label
                  text={row().root && !row().custom ? t(row().title) : row().title}
                  size="meta"
                  tone={row().heading ? "muted" : statusTone(row().file?.status)}
                  bold={row().root}
                  grow={!row().stats}
                />
                <If when={dropTarget()?.id === row().id}>
                  <Icon name="ArrowRight" size={12} color={colors().accent} />
                  <Label
                    text={t("Move here") + " · " + dropTarget()!.count}
                    size="small"
                    tone="accent"
                  />
                </If>
                <If when={row().folder}>
                  <View style={{ maxWidth: 60 }}>
                    <Label text={row().folder!} tone="muted" size="small" />
                  </View>
                </If>
                <If when={row().active}>
                  <Label text={t("Active")} size="small" tone="accent" />
                </If>
                <If when={row().count !== undefined}>
                  <Label text={String(row().count)} size="small" tone="muted" />
                </If>
                <If when={row().stats}>
                  {(stats) => (
                    <>
                      <View class="flex-1" />
                      <ChangeStats summary added={stats().added} deleted={stats().deleted} />
                    </>
                  )}
                </If>
                <If when={row().file}>
                  {(file) => (
                    <>
                      <If
                        when={
                          file().source === "conflict" ? p.conflictStatus?.(file().path) : undefined
                        }
                      >
                        {(status) => <Label text={status()} tone="modified" size="small" />}
                      </If>
                      <ChangeStats added={file().added} deleted={file().deleted} />
                      <Label
                        text={statusLabel(file().status)}
                        size="small"
                        bold
                        tone={statusTone(file().status)}
                      />
                    </>
                  )}
                </If>
                <If when={summaryOf(row())}>
                  {(summary) => (
                    <View
                      testID={"folder-changes:" + row().directory}
                      class="flex-row items-center gap-1"
                      style={{ flexShrink: 0 }}
                    >
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: colors()[summary().tone],
                        }}
                      />
                      <Label
                        text={summary().count > 99 ? "99+" : String(summary().count)}
                        size="small"
                        bold
                        tone={summary().tone}
                      />
                    </View>
                  )}
                </If>
              </View>
            </View>
          )}
        </List>
      </View>
    </View>
  );
}

function TreeCheck(p: {
  state: () => ReturnType<typeof selectionState>;
  id: string;
  toggle: () => void;
  staging?: boolean;
  disabled?: boolean;
}) {
  const state = computed(p.state);
  return (
    <Checkbox
      disabled={p.disabled}
      checked={state() === true}
      indeterminate={state() === "mixed"}
      tooltip={
        <Hint
          label={
            p.staging
              ? state() === true
                ? "Unstage"
                : "Stage"
              : state() === true
                ? "Exclude"
                : "Include"
          }
        />
      }
      accessibilityLabel={
        (p.staging ? (state() === true ? "Unstage " : "Stage ") : "Include ") + p.id
      }
      class="items-center justify-center"
      style={{ width: 20, height: layout.fileRow }}
      onChange={p.toggle}
      indicatorClass="items-center justify-center"
      indicatorStyle={boxStyle(state())}
      indicator={<Mark state={state()} />}
    />
  );
}
