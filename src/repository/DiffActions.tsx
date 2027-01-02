import { useRemoteLink } from "./remoteLink";
import { revealLabel } from "../platform";
import { canOpenExternalFile, openExternalFile } from "../ui/files/ExternalFileActions";
import { command } from "../settings/commands";
import { buttonGroups } from "../ui/menu";
import { MenuTrigger } from "../ui/MenuTrigger";
import { identity } from "../ui/files/tree";
import { cleanup, computed, effect, keymap, signal, token, View } from "nsh";
import { type DiffHunkBounds, type DiffHunk, type DiffLineRange, type DiffViewRef } from "nsh/base";
import { colors, layout } from "../design/theme";
import { Checkbox } from "nsh-ui";
import { selectionState } from "../ui/Check";
import { t } from "../settings/i18n";
import { barHeight, toolbarTop, visibleChanges } from "../ui/diff/floating";
import { Button, Hint, iconHoverClass } from "../ui/Controls";
import { useCopy } from "../ui/Copy";
import { FeedbackContext } from "../ui/Feedback";
import { editGroups, ranges, selectedIds } from "../ui/diff/selection";
import { parsePatch, selectedPatch, type PartialAction } from "../git/partial";
import type { Change } from "../git/parse";
import { stagingLineMap, type DiffPart } from "../ui/diff/combined";
import type { Workbench } from "./workbench";

type Target = { rows: DiffLineRange[]; hunk?: number; part?: DiffPart };

export function diffActions(
  w: Workbench,
  fileForSide: () => Change | null,
  patchForSide: () => string | undefined,
  activeTools: () => boolean,
  restoreActions: () => void,
  parts: () => DiffPart[] = () => [],
  combined: () => boolean = () => false,
) {
  const link = useRemoteLink(w);
  const copy = useCopy(),
    notify = FeedbackContext();
  const target = signal<Target | null>(null);
  const lineIds = signal<Set<number> | null>(null);
  const confirm = signal(false);
  let view: DiffViewRef | undefined;
  let serial = 0;
  function select(next: Target | null) {
    overTools = false;
    serial++;
    confirm.set(false);
    lineIds.set(null);
    target.set(next);
  }
  const bounds = signal<DiffHunkBounds[]>([]),
    hunks = signal<DiffHunk[]>([]);
  const size = signal({ width: 0, height: 0 }),
    offset = signal(0);
  const visible = computed(() => visibleChanges(bounds(), offset(), size().height));
  const mapping = computed(() => {
    const patch = patchForSide();
    if (!combined() || !patch || !parts().length || !hunks().length) return null;
    try {
      const display = parsePatch(patch);
      return {
        display,
        map: stagingLineMap(display, parts()),
        groups: editGroups(display, hunks()).groups,
      };
    } catch {
      return null;
    }
  });
  function source(ids: Iterable<number> | undefined) {
    const map = mapping()?.map;
    if (!map || !ids) return null;
    let part: DiffPart | undefined;
    const original = new Set<number>();
    for (const id of ids) {
      const entry = map.get(id);
      if (!entry || (part && entry.part !== part)) return null;
      part = entry.part;
      original.add(entry.id);
    }
    return part ? { part, ids: original } : null;
  }
  const partEdit = (index: number) => source(mapping()?.groups[index]);
  const selectedPart = () => {
    const item = target();
    if (!combined() || !item) return null;
    return item.hunk === undefined ? (item.part ?? null) : (partEdit(item.hunk)?.part ?? null);
  };
  const selectedFile = () => selectedPart()?.file ?? fileForSide();
  const selectedPatchText = () => selectedPart()?.patch ?? patchForSide();
  const rail = () =>
    combined() ||
    (!!patchForSide() &&
      fileForSide()?.status === "M" &&
      (index() || fileForSide()?.source === "work"));
  const edits = computed(() => {
    const patch = patchForSide();
    if (!combined() && patch && hunks().length && writable()) {
      try {
        return editGroups(parsePatch(patch), hunks());
      } catch (error) {
        return { groups: [], ids: [], error: String(error) };
      }
    }
    return { groups: [], ids: [] };
  });
  const checked = computed(() => {
    const file = fileForSide();
    if (!file || w.lists().staging) return new Set<number>();
    const id = identity(file),
      part = w.parts().get(id);
    if (part) return part.preview === patchForSide() ? part.ids : new Set<number>();
    return new Set(w.checked().has(id) ? edits().ids : []);
  });
  function state(hunk: number) {
    if (w.lists().staging)
      return combined()
        ? partEdit(hunk)?.part.file.source === "index"
          ? true
          : partEdit(hunk)
            ? false
            : "mixed"
        : index();
    const ids = edits().groups[hunk] ?? [];
    return selectionState(ids.filter((id) => checked().has(id)).length, ids.length);
  }
  function check(next: Set<number>) {
    if (w.lists().staging) return;
    const file = fileForSide(),
      preview = patchForSide();
    if (!file || !preview || busy()) return;
    w.setPart(
      identity(file),
      next.size
        ? { preview, context: w.diffOptions().context, ids: next, total: edits().ids.length }
        : undefined,
    );
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pinned = false;
  let overTools = false;
  function reset() {
    hold();
    pinned = false;
    bounds.set([]);
    hunks.set([]);
    offset.set(0);
    view = undefined;
    select(null);
  }
  cleanup(reset);
  function attach(node: DiffViewRef) {
    reset();
    view = node;
    // 初次布局事件可能早于 ref 回调。重新读取边界，避免 reset 清掉首屏可点击区域。
    void Promise.all([node.hunks(), node.hunkBounds()])
      .then(([data, boxes]) => {
        if (view !== node) return;
        hunks.set(data);
        if (!bounds().length) bounds.set(boxes);
      })
      .catch((error) => {
        if (view === node) notify(String(error), "error");
      });
  }
  function clear() {
    hold();
    pinned = false;
    view?.setSelectedLines(null);
    select(null);
  }
  effect(() => {
    const item = target();
    if (combined() && item?.part && !parts().includes(item.part)) clear();
  });
  async function resolveCombinedLine(node: DiffViewRef, range: DiffLineRange, item: Target) {
    const snapshot = mapping();
    if (!snapshot) return;
    try {
      const ids = await selectedIds(node, snapshot.display, [range]);
      if (node !== view || target() !== item || snapshot !== mapping()) return;
      const result = source(ids);
      if (result) {
        target.set({ ...item, part: result.part });
        lineIds.set(result.ids);
      }
    } catch {
      // 上下文或跨基线选区不提供写操作。
    }
  }
  function line(range: DiffLineRange | null) {
    if (combined()) {
      pinned = !!range;
      const item = range ? { rows: [range] } : null;
      select(item);
      if (range && item && view) void resolveCombinedLine(view, range, item);
      return;
    }
    const changed =
      range &&
      hunks().some(
        (h) =>
          h.file === 0 &&
          ranges(h).some(
            (r) => r.side === range.side && r.start <= range.end && range.start <= r.end,
          ),
      );
    pinned = !!changed;
    const item = range && changed ? { rows: [range] } : null;
    select(item);
    const node = view,
      file = fileForSide(),
      patch = patchForSide();
    if (!item || !node || !patch || !writable()) return;
    const current = () =>
      item === target() && node === view && file === fileForSide() && patch === patchForSide();
    void (async () => {
      try {
        const ids = await selectedIds(node, parsePatch(patch), item.rows);
        if (current()) lineIds.set(ids);
      } catch (error) {
        if (current()) notify(String(error), "error");
      }
    })();
  }
  effect(() => {
    if (target() && activeTools()) return keymap.bind("escape", clear);
  });
  function hunk(h: DiffHunk) {
    if (target()?.hunk === h.index) return;
    if (target() && target()?.hunk === undefined) view?.setSelectedLines(null);
    select({ rows: ranges(h), hunk: h.index });
  }
  function toggle(h: DiffHunk) {
    hold();
    if (combined()) {
      try {
        const edit = partEdit(h.index);
        if (!edit) return;
        const { part, ids } = edit;
        clear();
        void w.applyPartial(
          part.file,
          part.patch,
          w.diffOptions().context,
          ids,
          part.file.source === "index" ? "Unstage lines" : "Stage lines",
        );
      } catch (error) {
        notify(String(error), "error");
      }
      return;
    }
    const rows = edits(),
      ids = rows.groups[h.index];
    if (!ids?.length)
      return notify(("error" in rows && rows.error) || "Unsupported patch", "error");
    if (w.lists().staging) {
      const file = fileForSide(),
        patch = patchForSide();
      if (!file || !patch) return;
      clear();
      return void w.applyPartial(file, patch, w.diffOptions().context, new Set(ids), stage());
    }
    toggleIncluded(ids);
    pinned = true;
    hunk(h);
  }
  function scroll(y: number) {
    if (y === offset()) return;
    offset.set(y);
    if (target()?.hunk !== undefined) clear();
  }
  function leave() {
    if (pinned || confirm() || !target() || timer !== undefined || target()?.hunk === undefined)
      return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!pinned && !confirm()) select(null);
    }, 160);
  }
  function hold() {
    clearTimeout(timer);
    timer = undefined;
  }
  function hover(y: number) {
    if (overTools || !rail() || confirm() || busy() || (target() && target()?.hunk === undefined))
      return;
    const row = visible().find((r) => y >= r.top && y < r.bottom);
    if (!row) {
      if (!pinned) leave();
      return;
    }
    hold();
    if (pinned && target()?.hunk === row.index) return;
    pinned = false;
    const h = hunks()[row.index];
    if (h) hunk(h);
  }
  const regular = () =>
    !w.expandedDiff() && !w.diffOptions().ignore && selectedFile()?.status === "M";
  const index = () => selectedFile()?.source === "index";
  const writable = () =>
    regular() &&
    (!combined() || !!selectedPart()) &&
    (index() || selectedFile()?.source === "work") &&
    !w.pending();
  const busy = () =>
    !!w.writing() ||
    w.busy().includes("Changes") ||
    !!w.review() ||
    w.lines() ||
    (combined() && w.busy().some((task) => ["Diff", "Other Diff", "Staging Diff"].includes(task)));
  async function run(action: PartialAction | "Copy patch" | "Copy text") {
    const node = view,
      item = target(),
      file = selectedFile(),
      patch = selectedPatchText();
    if (!node || !item || !file || !patch || !activeTools()) return;
    const token = ++serial;
    const context = w.diffOptions().context;
    try {
      if (action === "Copy text") {
        const text = await node.selectedText();
        if (token === serial && file === selectedFile() && patch === selectedPatchText())
          await copy(text);
        return;
      }
      if (!regular()) return;
      const parsed = parsePatch(patch);
      const ids = combined()
        ? item.hunk !== undefined
          ? partEdit(item.hunk)?.ids
          : lineIds()
        : await selectedIds(node, parsed, item.rows);
      if (!ids?.size) return;
      if (
        serial !== token ||
        file !== selectedFile() ||
        patch !== selectedPatchText() ||
        !regular() ||
        !activeTools()
      )
        return;
      if (action === "Copy patch") return await copy(selectedPatch(parsed, ids, false));
      if (!writable() || busy()) return;
      if (action === "Discard lines" && !confirm()) {
        confirm.set(true);
        return;
      }
      clear();
      await w.applyPartial(file, patch, context, ids, action);
    } catch (error) {
      if (serial === token) notify(String(error), "error");
    }
  }

  function anchor(item: Target) {
    if (item.hunk !== undefined) return item.hunk;
    return (
      hunks().find((h) =>
        ranges(h).some((r) =>
          item.rows.some((s) => s.side === r.side && s.start <= r.end && s.end >= r.start),
        ),
      )?.index ?? -1
    );
  }
  const narrow = () => size().width < 330;
  const stage = () => (index() ? "Unstage lines" : "Stage lines");
  // 编辑文件使用工作树路径，暂存区行号和历史行号不能直接用于定位。
  function editableFile() {
    const file = fileForSide();
    if (
      !file ||
      file.binary ||
      file.submodule ||
      file.status === "D" ||
      file.source === "conflict" ||
      busy()
    )
      return;
    if (
      file.source !== "work" &&
      w.files().some((f) => f.path === file.path && (f.source === "conflict" || f.status === "D"))
    )
      return;
    return file;
  }
  function editorRow(item: Target) {
    const file = fileForSide();
    return file &&
      (file.source === "work" || (combined() && file.source === "index")) &&
      file.status !== "D" &&
      !file.binary &&
      !file.submodule &&
      !w.fileDrafts.has(file.path) &&
      !busy()
      ? item.rows.find((row) => row.side === "new")
      : undefined;
  }
  async function openEditor(item: Target) {
    const row = editorRow(item),
      node = view,
      file = fileForSide(),
      patch = patchForSide();
    if (!row || !node || !file) return;
    try {
      const line = await node.lineInfo("new", row.start);
      // Diff 内部下标不含补丁偏移。只接受仍属于当前预览的新侧实际文件行号。
      if (
        node !== view ||
        file !== fileForSide() ||
        patch !== patchForSide() ||
        target() !== item ||
        !editorRow(item)
      )
        return;
      if (line?.file === 0 && line.side === "new" && line.number > 0)
        w.openEditor(file.path, line.number);
    } catch (error) {
      if (node === view && file === fileForSide()) notify(String(error), "error");
    }
  }
  command(
    "openLine",
    () => {
      const item = target();
      if (item) void openEditor(item);
    },
    () => w.canNavigate() && activeTools() && !!target() && !!editorRow(target()!),
  );
  function menu(item: Target) {
    const entries: string[] = [];
    const changes: string[] = [];
    const action = (id: string) => ({ id, label: t(id) });
    const disk = editableFile();
    if (disk) {
      entries.push("Open in Editor");
      if (disk.source === "work" || disk.source === "untracked") {
        entries.push(revealLabel);
        if (canOpenExternalFile(disk.path)) entries.push("Open with default app");
      }
    }
    if (editorRow(item)) entries.push("Open line in editor");
    if (item.hunk === undefined) {
      if (!w.lists().staging && writable() && lineIds()?.size && anchor(item) >= 0) {
        const group = edits().groups[anchor(item)];
        if (group?.length && [...lineIds()!].every((id) => group.includes(id)))
          changes.push(allIncluded(group) ? "Exclude Entire Change" : "Include Entire Change");
      }
    }
    const copies = item.hunk === undefined ? [action("Copy text")] : [];
    if (regular()) copies.push(action("Copy patch"));
    if (
      w.remotes().length &&
      item.hunk === undefined &&
      item.rows.length === 1 &&
      item.rows[0].side === "new" &&
      fileForSide()?.status !== "D"
    )
      copies.push(action("Remote Link"));
    const items: { id: string; label: string; checked?: boolean; disabled?: boolean }[] = [];
    const file = fileForSide();
    if (
      item.hunk !== undefined &&
      file?.source === "work" &&
      file.status === "M" &&
      writable() &&
      !busy() &&
      !w.lists().staging &&
      edits().groups[item.hunk]?.length
    ) {
      const split = w.splits().get(file.path);
      const line = edits().groups[item.hunk][0];
      const owner = split
        ? [...split.groups].find(([, ids]) => ids.includes(line))?.[0]
        : new Map(w.lists().assignments).get(file.path);
      const lists = w.lists().lists;
      if (lists.length > 8) items.push({ id: "search-list", label: t("Find Changelist…") });
      for (const list of lists.slice(0, 8))
        items.push({
          id: "move:" + list.id,
          checked: owner === list.id,
          disabled: owner === list.id,
          label: t("Move Change to") + " · " + (list.id === "default" ? t(list.title) : list.title),
        });
      items.push({ id: "new-list", label: t("New Changelist…") });
    }
    return buttonGroups(
      changes.map(action),
      items,
      writable() && !index() && narrow() ? [{ ...action("Discard…"), destructive: true }] : [],
      entries.map(action),
      copies,
    );
  }
  const menuItems = computed(() => {
    const item = target();
    return item ? menu(item) : [];
  });
  function choose(id: string, item: Target) {
    hold();
    pinned = true;
    if (id === "Include Entire Change" || id === "Exclude Entire Change") {
      const group = edits().groups[anchor(item)];
      if (group?.length && allIncluded(group) === (id === "Exclude Entire Change"))
        toggleIncluded(group);
      return;
    }
    if (
      (id.startsWith("move:") || id === "new-list" || id === "search-list") &&
      item.hunk !== undefined
    ) {
      const file = fileForSide(),
        patch = patchForSide(),
        ids = edits().groups[item.hunk];
      if (file && patch && ids?.length && writable() && !busy()) {
        if (id.startsWith("move:")) w.moveBlock(file, patch, ids, id.slice(5));
        else {
          const split = w.splits().get(file.path);
          const owner = split
            ? [...split.groups].find(([, lines]) => lines.includes(ids[0]))?.[0]
            : new Map(w.lists().assignments).get(file.path);
          w.moveDialog.set({
            paths: [file.path],
            create: id === "new-list",
            block: { file, preview: patch, ids, owner },
          });
        }
      }
      return;
    }
    if (id === revealLabel || id === "Open with default app") {
      const file = editableFile();
      if (
        file &&
        (file.source === "work" || file.source === "untracked") &&
        item === target() &&
        activeTools() &&
        w.canNavigate()
      )
        void openExternalFile(w.repo.root, file.path, id === revealLabel).catch((error) =>
          notify(String(error), "error"),
        );
      return;
    }
    if (id === "Remote Link") {
      const node = view,
        file = fileForSide(),
        row = item.rows[0];
      if (!node || !file || !row || target() !== item) return;
      const sha =
        file.range?.to?.sha ??
        (file.source === "commit" && !file.range
          ? (file.revision ?? w.selected())?.sha
          : undefined);
      if (file.source === "commit" && !sha && !file.range) return;
      void Promise.all([node.lineInfo("new", row.start), node.lineInfo("new", row.end)])
        .then(([a, b]) => {
          if (
            node === view &&
            target() === item &&
            file === fileForSide() &&
            a?.number &&
            b?.number
          )
            link(file.path, a.number, b.number, sha);
        })
        .catch((error) => notify(String(error), "error"));
      return;
    }
    if (id === "Open in Editor") {
      const file = editableFile();
      if (file && item === target() && activeTools() && w.canNavigate()) w.openEditor(file.path);
      return;
    }
    if (id === "Open line in editor") return void openEditor(item);
    if (id === "Discard…") return void run("Discard lines");
    if (id === "Copy patch" || id === "Copy text") void run(id);
  }
  const toolbarHeight = () => Math.max(barHeight, layout.button + 2);
  const position = computed(() => {
    const item = target();
    return item ? toolbarTop(visible(), anchor(item), size().height, toolbarHeight()) : null;
  });
  function includedIds(item: Target) {
    return item.hunk === undefined ? lineIds() : edits().groups[item.hunk];
  }
  function allIncluded(ids: Set<number> | number[] | null | undefined) {
    if (!ids) return false;
    const current = checked();
    for (const id of ids) if (!current.has(id)) return false;
    return true;
  }
  function toggleIncluded(ids: Set<number> | number[] | null | undefined) {
    if (!ids || !writable() || busy() || w.lists().staging) return;
    const next = new Set(checked());
    const remove = allIncluded(ids);
    for (const id of ids)
      if (remove) next.delete(id);
      else next.add(id);
    check(next);
  }
  const stageLabel = (hunk?: number) =>
    (hunk !== undefined && combined() ? partEdit(hunk)?.part.file.source === "index" : index())
      ? "Unstage"
      : "Stage";
  function Floating() {
    return (
      <>
        <If when={rail()}>
          <Each of={visible()}>
            {(row) => (
              <Checkbox
                disabled={busy() || !!w.pending() || (combined() && !partEdit(row().index))}
                checked={state(row().index) === true}
                indeterminate={state(row().index) === "mixed"}
                accessibilityLabel={
                  (w.lists().staging ? stageLabel(row().index) : "Include") +
                  " " +
                  (row().index + 1)
                }
                class={"absolute items-center justify-center rounded " + iconHoverClass}
                tooltip={
                  <Hint
                    label={
                      !(combined()
                        ? !w.expandedDiff() && !w.diffOptions().ignore && !w.pending()
                        : writable())
                        ? "Restore change actions"
                        : w.lists().staging
                          ? stageLabel(row().index)
                          : state(row().index) === true
                            ? "Exclude"
                            : "Include"
                    }
                  />
                }
                style={{ left: 0, top: Math.max(0, row().top), width: 22, height: 20 }}
                onChange={() => {
                  const h = hunks()[row().index];
                  if (!h || busy() || w.pending()) return;
                  if (combined() ? !w.expandedDiff() && !w.diffOptions().ignore : writable())
                    toggle(h);
                  else restoreActions();
                }}
                size="sm"
              />
            )}
          </Each>
        </If>
        <If when={activeTools() && position() !== null}>
          <Tools />
        </If>
      </>
    );
  }
  // 整屏都是修改时借用文件工具栏，窄窗下参与换行以免遮挡窗口操作。
  function HeaderActions(p: { inline?: boolean }) {
    return (
      <If when={activeTools() && position() === null && target()}>
        <Tools inline={p.inline} />
      </If>
    );
  }
  function Tools(p: { inline?: boolean }) {
    return (
      <If when={target()}>
        {(item) => (
          <View
            class={p.inline ? "flex-row items-center" : "absolute flex-row items-center"}
            accessibilityLabel="Change actions"
            onMouseEnter={() => {
              overTools = true;
              hold();
            }}
            onMouseLeave={() => {
              overTools = false;
              leave();
            }}
            style={{
              ...(p.inline
                ? { flexShrink: 0 }
                : { right: position() === null ? 38 : 13, top: position() ?? 5 }),
              height: toolbarHeight(),
              borderRadius: token("popover-radius"),
              overflow: "hidden",
              backgroundColor: colors().canvas,
              borderColor: colors().line,
              borderWidth: 1,
            }}
          >
            <If when={confirm()}>
              <Button
                small
                tone="negative"
                label="Discard changes"
                icon="Check"
                disabled={busy()}
                action={() => void run("Discard lines")}
              />
            </If>
            <If when={!confirm()}>
              <If when={rail() && !writable() && !w.pending()}>
                <Button
                  compact
                  icon="RotateCcwClock"
                  label="Restore change actions"
                  action={restoreActions}
                />
              </If>
              <If when={writable()}>
                <Button
                  compact
                  label={
                    w.lists().staging
                      ? stageLabel()
                      : allIncluded(includedIds(item()))
                        ? "Exclude"
                        : "Include"
                  }
                  icon={
                    w.lists().staging
                      ? index()
                        ? "Minus"
                        : "Plus"
                      : allIncluded(includedIds(item()))
                        ? "Minus"
                        : "Plus"
                  }
                  disabled={
                    busy() ||
                    (combined() && item().hunk === undefined && !lineIds()) ||
                    (!w.lists().staging && !includedIds(item()))
                  }
                  action={() => {
                    if (w.lists().staging) void run(stage());
                    else toggleIncluded(includedIds(item()));
                  }}
                />
                <If when={!index() && !narrow()}>
                  <Button
                    compact
                    label="Discard…"
                    icon="Undo2"
                    disabled={busy()}
                    action={() => void run("Discard lines")}
                  />
                </If>
              </If>
              <If when={menuItems().length}>
                <MenuTrigger
                  icon="Ellipsis"
                  accessibilityLabel="More change actions"
                  items={menuItems()}
                  onSelect={(e) => choose(e.id, item())}
                  hint="More"
                />
              </If>
            </If>
          </View>
        )}
      </If>
    );
  }
  return {
    selectedPart,
    hunks,
    attach,
    reset,
    line,
    Floating,
    HeaderActions,
    rail,
    bounds,
    size,
    scroll,
    hover,
    leave,
    clear,
  };
}
