import { reviewQueue } from "./fileReview";
import { Progress } from "nsh-ui";
import { recorded, workingFileKeys } from "../settings/actions";
import { settings } from "../settings/store";
import { command } from "../settings/commands";
import { pickerEscape } from "../ui/listNavigation";
import { menuGroups } from "../ui/menu";
import { validListName } from "./MoveList";
import { selectedLines, segments } from "./hunkLists";
import { sliceId, rowIdentity } from "../ui/files/tree";
import { shortcutLabel } from "../settings/shortcuts";
import { folderSummaries } from "../ui/files/appearance";
import { fileMenu, openWithItems } from "./WorkingFileActions";
import type { HistoryPatch } from "../git/historyPatch";
import { versionGroups } from "./VersionView";
import type { MenuItem } from "nsh/desktop";
import { canRollback, changeFiles, ignoreRule } from "../git/write";
import type { Change } from "../git/parse";
import { identity, type Row } from "../ui/files/tree";
import { chinese, t } from "../settings/i18n";
import { ConfirmDiscard } from "./FileActions";
import { Input } from "nsh/base";
import { dialogField } from "../ui/Dialog";
import { Draft } from "./Draft";
import { Details } from "./Details";
import { Branches } from "./Branches";
import { cleanup, computed, effect, signal, untracked, View } from "nsh";
import { colors, type } from "../design/theme";
import { Label, Button, Segments } from "../ui/Controls";
import { FileTree, type GroupCheck } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

const gutter = 12;
export function sidebarStyle(width: number) {
  return { width, paddingHorizontal: gutter, backgroundColor: colors().sidebar };
}

export function Panel(p: { openLinked: (path: string) => void; w: Workbench; width: number }) {
  const w = p.w;
  const changes = () => w.tab() === "Changes" && !w.discard().length && !prompt();
  const clean = () =>
    changes() && !w.files().length && !w.errors().Changes && !w.busy().includes("Changes");
  const commit = () => w.tab() === "Commit" && w.selected();
  const patch = signal<HistoryPatch | null>(null);
  const single = () =>
    commit() && !w.tree() && !w.range() && !w.selectedStash() && w.picked().length <= 1;
  effect(() => {
    const request = patch();
    if (request && (!single() || request.commit.sha !== w.selected()?.sha)) patch.set(null);
  });
  function historyContext(row: Row, files: Change[]): MenuItem[] {
    const file = row.file;
    const state = w.commitState(),
      c = w.selected();
    if (!c || !single()) return [];
    const versions =
      file && !file.submodule && files.length === 1 ? versionGroups(file) : undefined;
    const inspect = (mode: string): MenuItem => ({
      label: t(mode),
      disabled: !!w.writing(),
      destructive: mode === "Restore File…",
      onSelect: () => {
        if (!file || !single() || w.selected()?.sha !== c.sha || w.writing()) return;
        if (mode === "Show File History") w.follow(file);
        else w.inspectVersion(file, mode);
      },
    });
    const apply =
      state &&
      !w.pending() &&
      !w.writing() &&
      (file || row.directory) &&
      files.length &&
      !files.some((f) => f.submodule);
    return menuGroups(
      versions ? versions.comparisons.map(inspect) : [],
      versions ? ["Show File History", ...versions.annotations].map(inspect) : [],
      apply
        ? (["Cherry-Pick Selected Changes", "Revert Selected Changes"] as const).map((action) => ({
            label: t(action) + "…",
            onSelect: () => {
              if (
                single() &&
                w.selected()?.sha === c.sha &&
                state === w.commitState() &&
                !w.pending() &&
                !w.writing()
              )
                patch.set({ commit: c, state, files, action });
            },
          }))
        : [],
      versions ? versions.restore.map(inspect) : [],
    );
  }
  const staging = () => w.lists().staging;
  const owners = computed(() => new Map(w.lists().assignments));
  const prompt = signal<{
    kind: "Rename" | "Delete" | "Save" | "Ignore";
    id?: string;
    files?: Change[];
    directory?: string;
  } | null>(null);
  const name = signal("");
  const conflicts = computed(() => w.files().filter((f) => f.source === "conflict"));
  const resolving = () => !!conflicts().length || !!(w.pending() && w.resolvedFiles().size);
  const progress = () =>
    w.resolvedFiles().size + " / " + (w.resolvedFiles().size + conflicts().length);
  function changeGroups() {
    const normal = w.groups();
    if (!resolving()) return normal;
    const resolved: Change[] = [],
      other: Change[] = [];
    const seen = new Set<string>();
    for (const g of normal)
      for (const file of g.files) {
        if (file.source === "conflict" || seen.has(identity(file))) continue;
        seen.add(identity(file));
        (w.resolvedFiles().has(file.path) ? resolved : other).push(file);
      }
    return [
      { title: "Conflicts", files: conflicts() },
      { title: "Resolved files", files: resolved },
      { title: "Other changes", files: other },
    ].filter((g) => g.files.length);
  }
  const groups = computed(() =>
    changes()
      ? changeGroups().map((group) => ({ ...group, summary: true }))
      : commit()
        ? (w.detail().groups ?? [
            {
              heading: true,
              title: w.tree() ? "Repository files" : "Changed files",
              summary: !w.tree(),
              files: w.detail().files,
            },
          ])
        : [],
  );
  const reviewAvailable = () => changes() && !resolving() && w.files().length > 0;
  const reviewOn = () => reviewAvailable() && w.reviewingFiles();
  const reviewPaths = computed(() => new Set(groups().flatMap((g) => g.files.map((f) => f.path))));
  const visibleGroups = computed(() =>
    reviewOn() && w.hideReviewed()
      ? groups().map((g) => ({ ...g, files: g.files.filter((f) => !w.fileReviews().has(f.path)) }))
      : groups(),
  );
  const activeCheck = signal<GroupCheck | null>(null);
  const reviewList = signal<Change[]>([]);
  const nextReview = () => reviewQueue(reviewList(), w.fileReviews(), w.active()?.path);
  const reviewed = () => !!w.active() && w.fileReviews().has(w.active()!.path);
  const stagedPaths = computed(
    () =>
      new Set(
        w
          .files()
          .filter((f) => f.source === "index")
          .map((f) => f.path),
      ),
  );
  const currentRow = computed(() => {
    const file = w.active();
    if (!file || !changes()) return file;
    const split = w.splits().get(file.path);
    const listSlice =
      split && file.listSlice && split.groups.has(file.listSlice)
        ? file.listSlice
        : split?.groups.keys().next().value;
    return listSlice === file.listSlice ? file : { ...file, listSlice };
  });
  const rowSelection = computed(() => {
    const checked = new Set(w.checked()),
      mixed = new Set([...w.parts()].filter(([, p]) => p.ids.size < p.total).map(([id]) => id));
    for (const [path, split] of w.splits()) {
      const id = "work:" + path;
      const selected = selectedLines(split, checked.delete(id), w.parts().get(id));
      mixed.delete(id);
      for (const [list, lines] of split.groups) {
        const key = sliceId(id, list),
          count = lines.filter((i) => selected.has(i)).length;
        if (count) checked.add(key);
        if (count && count < lines.length) mixed.add(key);
      }
    }
    return { checked, mixed };
  });
  const checked = computed(() =>
    staging()
      ? new Set(
          w
            .files()
            .filter((f) => f.source === "index")
            .map(identity),
        )
      : rowSelection().checked,
  );
  const mixed = computed(() =>
    staging()
      ? new Set(
          w
            .files()
            .filter(
              (f) => (f.source === "work" || f.source === "untracked") && stagedPaths().has(f.path),
            )
            .map(identity),
        )
      : rowSelection().mixed,
  );
  function actual(files: Change[]) {
    if (!staging()) return files;
    const ids = new Set(files.map(identity));
    const paths = new Set(
      files.filter((f) => f.source === "work" || stagedPaths().has(f.path)).map((f) => f.path),
    );
    return w
      .files()
      .filter((f) => ids.has(identity(f)) || (f.source !== "conflict" && paths.has(f.path)));
  }
  function write(action: "Stage" | "Unstage" | "Ignore", selection: Change[], directory?: string) {
    if (!selection.length || w.pending() || w.writing()) return;
    void w.write(
      action,
      async (git) => {
        await changeFiles(git, selection, action, directory);
      },
      true,
      "changes",
    );
  }
  // 扩大部分勾选前保留原范围，刷新、切换模式或重新选行后旧确认不可用。
  const expansion = signal<{ count: number; apply: () => void } | null>(null);
  // 侧栏的就地确认只在当前面板可见且没有上层弹窗时处理 Esc。
  const composing = pickerEscape(
    () => {
      if (patch()) patch.set(null);
      else if (prompt()) prompt.set(null);
      else expansion.set(null);
    },
    () =>
      w.canNavigate() &&
      ((w.tab() === "Changes" && !!(prompt() || expansion())) ||
        (w.tab() === "Commit" && !!patch())),
  );
  effect(() => {
    w.checked();
    w.parts();
    w.commitState();
    w.tab();
    expansion.set(null);
  });
  function check(ids: Set<string>, touched: string[]) {
    if (!changes() || w.writing()) return;
    if (!staging()) {
      const count = touched.filter((id) => ids.has(id) && mixed().has(id)).length;
      if (!count) return w.checkRows(ids, touched);
      const parts = w.parts(),
        checked = w.checked(),
        state = w.commitState();
      expansion.set({
        count,
        apply: () => {
          expansion.set(null);
          if (
            changes() &&
            !staging() &&
            !w.writing() &&
            state &&
            state === w.commitState() &&
            parts === w.parts() &&
            checked === w.checked()
          )
            w.checkRows(ids, touched);
        },
      });
      return;
    }
    const selected = new Set(touched);
    const files = actual(w.files().filter((f) => selected.has(identity(f))));
    const include = touched.some((id) => ids.has(id));
    write(
      include ? "Stage" : "Unstage",
      files.filter((f) =>
        include ? f.source === "work" || f.source === "untracked" : f.source === "index",
      ),
    );
  }
  function edit(kind: "Rename" | "Delete" | "Save", id?: string) {
    name.set(
      kind === "Save"
        ? (w.lists().lists.find((l) => l.id === id)?.description ?? "")
        : kind === "Rename"
          ? (w.lists().lists.find((list) => list.id === id)?.title ?? "")
          : "",
    );
    prompt.set({ kind, id });
  }
  function validName() {
    return validListName(w.lists(), name());
  }
  function finish() {
    const request = prompt();
    if (!request || w.writing()) return;
    const state = w.lists();
    if (request.kind === "Save") {
      w.updateLists({
        ...state,
        lists: state.lists.map((l) =>
          l.id === request.id ? { ...l, description: name().trim() || undefined } : l,
        ),
      });
    } else if (request.kind === "Ignore") write("Ignore", request.files ?? [], request.directory);
    else if (request.kind === "Delete" && request.id !== "default") {
      w.updateLists({
        ...state,
        lists: state.lists.filter((list) => list.id !== request.id),
        active: state.active === request.id ? "default" : state.active,
        assignments: state.assignments.map(([path, id]) => [
          path,
          id === request.id ? "default" : id,
        ]),
      });
    } else if (request.kind === "Rename" && request.id !== "default" && validName()) {
      w.updateLists({
        ...state,
        lists: state.lists.map((list) =>
          list.id === request.id ? { ...list, title: name().trim() } : list,
        ),
      });
    }
    prompt.set(null);
  }
  function confirm(action: "Discard Changes" | "Move to Trash", selection: Change[]) {
    if (!changes() || w.pending() || w.writing()) return;
    w.discardAction.set(action);
    w.discard.set(selection);
  }

  // 命令搜索只操作右侧正在预览的文件，不扩展到文件树中其他选中项。
  const currentChange = () => {
    const f = w.active();
    if (
      !w.canNavigate() ||
      !changes() ||
      resolving() ||
      !f ||
      w.pending() ||
      w.busy().includes("Changes") ||
      f.source === "conflict"
    )
      return;
    return w.files().find((item) => identity(item) === identity(f));
  };
  command(
    "moveFile",
    () => {
      const file = currentChange();
      if (file) w.moveDialog.set({ paths: [file.path] });
    },
    () => !staging() && !!currentChange(),
  );
  const discardable = () => {
    const file = currentChange();
    return file && canRollback(file) && !w.splits().has(file.path) && !w.stagingDiff()
      ? file
      : undefined;
  };
  command(
    "discardFile",
    () => {
      const file = discardable();
      if (file) {
        w.sidebar.set(true);
        confirm("Discard Changes", [file]);
      }
    },
    () => !!discardable(),
  );
  function currentPatch() {
    const c = w.selected(),
      file = w.active(),
      state = w.commitState();
    if (
      w.canNavigate() &&
      single() &&
      c &&
      file?.source === "commit" &&
      !file.submodule &&
      state &&
      !w.pending() &&
      !patch() &&
      w.detail().files.some((f) => f.path === file.path)
    )
      return { commit: c, state, files: [file] };
  }
  for (const id of ["pickFile", "revertFile"] as const)
    command(
      id,
      () => {
        const target = currentPatch();
        if (target) {
          w.sidebar.set(true);
          patch.set({
            ...target,
            action: id === "pickFile" ? "Cherry-Pick Selected Changes" : "Revert Selected Changes",
          });
        }
      },
      () => !!currentPatch(),
    );
  function context(row: Row, shown: Change[]): MenuItem[] {
    const file = row.file;
    if (!changes() || w.writing()) return [];
    const open: MenuItem[] = [];
    const inspect: MenuItem[] = [];
    if (file && shown.length <= 1 && !file.submodule) {
      const disk = file.status !== "D" && !file.path.endsWith("/");
      if (disk) {
        if (!file.binary && file.source !== "conflict")
          open.push({
            ...entry("Open in Editor", () => w.openEditor(file.path)),
            shortcut: "mod+down",
          });
        open.push(...openWithItems(w, file.path, entry));
      }
      if (w.headSha() && file.source !== "untracked" && file.status !== "A") {
        const path = file.oldPath ?? file.path;
        inspect.push(entry("Show File History", () => w.follow({ ...file, path })));
        if (!file.binary && file.source !== "conflict")
          inspect.push(
            entry("Annotate with Git Blame", () => {
              w.showFile(file);
              w.compareLocal(file, "Annotate with Git Blame");
            }),
          );
      }
    }
    if (file?.source === "conflict")
      return menuGroups(
        [
          entry("Open conflict", () => w.showFile(file)),
          entry("Compare sides", () => w.showFile(file, false, -1, true)),
        ],
        open,
        inspect,
      );
    if (resolving()) return menuGroups(open, inspect);
    const files = actual(shown);
    const ids = shown.filter((f) => f.source !== "conflict").map(rowIdentity);
    const paths = [...new Set(shown.filter((f) => f.source !== "conflict").map((f) => f.path))];
    const state = w.lists();
    const stage = files.filter((f) => f.source === "work" || f.source === "untracked");
    const unstage = files.filter((f) => f.source === "index");
    const actions: MenuItem[][] = [open, inspect];
    function entry(label: string, onSelect: () => void): MenuItem {
      return {
        label: t(label),
        onSelect: () => {
          if (changes() && !w.writing()) onSelect();
        },
      };
    }
    function include(on: boolean) {
      const next = new Set(checked());
      for (const id of ids)
        if (on) next.add(id);
        else next.delete(id);
      check(next, ids);
    }
    if (!staging()) {
      actions.push([
        ...(ids.some((id) => !checked().has(id) || mixed().has(id))
          ? [{ label: t("Include") + " · " + ids.length, onSelect: () => include(true) }]
          : []),
        ...(ids.some((id) => checked().has(id))
          ? [{ label: t("Exclude") + " · " + ids.length, onSelect: () => include(false) }]
          : []),
      ]);
      const assigned = shown.filter((f) => f.source === "untracked" && owners().has(f.path));
      const split = paths.some((path) => w.splits().has(path));
      const targets = state.lists;
      const current = (id: string) => !split && paths.every((path) => owners().get(path) === id);
      if (paths.length)
        actions.push([
          {
            label: t(split ? "Move Entire File to" : "Move to"),
            submenu: [
              ...(targets.length > 8
                ? [entry("Find Changelist…", () => w.moveDialog.set({ paths }))]
                : []),
              ...targets.slice(0, 8).map((list) => ({
                checked: current(list.id),
                disabled: current(list.id),
                label:
                  (list.id === "default" ? t(list.title) : list.title) +
                  " · " +
                  (current(list.id)
                    ? paths.length
                    : paths.filter((path) => w.splits().has(path) || owners().get(path) !== list.id)
                        .length),
                onSelect: () => {
                  if (changes() && !staging()) w.moveFiles(paths, list.id);
                },
              })),
              ...(assigned.length
                ? [
                    {
                      label: t("Untracked Files") + " · " + assigned.length,
                      onSelect: () => {
                        if (!changes() || staging() || w.writing()) return;
                        w.moveFiles(
                          assigned.map((f) => f.path),
                          "",
                        );
                      },
                    },
                  ]
                : []),
              entry("New Changelist…", () => {
                if (!changes() || staging() || w.writing()) return;
                w.moveDialog.set({ paths, create: true });
              }),
            ],
          },
        ]);
      if (row.listId) {
        const id = row.listId;
        actions.push([
          {
            ...entry("Set Active Changelist", () => w.updateLists({ ...w.lists(), active: id })),
            checked: state.active === id,
            disabled: state.active === id,
          },
          ...(ids.length
            ? [
                {
                  label: t("Include Only This Changelist") + " · " + ids.length,
                  onSelect: () => {
                    // 保留目标列表内已有的部分行范围，避免扩大提交。
                    if (changes() && !staging() && !w.writing())
                      w.checkRows(new Set(ids), ids, true);
                  },
                },
              ]
            : []),
        ]);
        actions.push([
          entry("New Changelist…", () => w.moveDialog.set({ paths: [], create: true })),
          entry("Edit Description…", () => edit("Save", id)),
          ...(id === "default"
            ? []
            : [
                entry("Rename…", () => edit("Rename", id)),
                {
                  ...entry("Delete Changelist…", () => edit("Delete", id)),
                  destructive: true,
                },
              ]),
        ]);
      }
    } else if (!w.pending()) {
      actions.push([
        ...(stage.length
          ? [{ label: t("Stage") + " · " + stage.length, onSelect: () => write("Stage", stage) }]
          : []),
        ...(unstage.length
          ? [
              {
                label: t("Unstage") + " · " + unstage.length,
                onSelect: () => write("Unstage", unstage),
              },
            ]
          : []),
      ]);
    }
    if (!w.pending()) {
      const fresh = files.filter((f) => f.source === "untracked");
      const directory = row.directory;
      const ignore =
        shown.length &&
        fresh.length === files.length &&
        (file ||
          (directory &&
            !w.files().some((f) => f.source !== "untracked" && f.path.startsWith(directory)))) &&
        (directory ? [directory] : fresh.map((f) => f.path)).every((path) => {
          try {
            ignoreRule(path);
            return true;
          } catch {
            return false;
          }
        });
      actions.push([
        ...(ignore
          ? [
              entry("Add to .gitignore…", () =>
                prompt.set({ kind: "Ignore", files: fresh, directory }),
              ),
            ]
          : []),
        ...(file && fresh.length
          ? [
              {
                ...entry("Move to Trash…", () => confirm("Move to Trash", fresh)),
                destructive: true,
              },
            ]
          : []),
      ]);
      const rollback = paths.some((path) => w.splits().has(path)) ? [] : files.filter(canRollback);
      const sides = [
        rollback.filter((f) => f.source === "index"),
        rollback.filter((f) => f.source === "work"),
      ];
      if (rollback.length)
        actions.push([
          {
            label: t("Discard Changes…"),
            destructive: true,
            ...(staging() && sides.every((part) => part.length)
              ? {
                  submenu: sides.map((part, i) => ({
                    label: t(i ? "Unstaged" : "Staged") + " · " + part.length,
                    onSelect: () => confirm("Discard Changes", part),
                  })),
                }
              : { onSelect: () => confirm("Discard Changes", rollback) }),
          },
        ]);
    }
    if (paths.length && !w.pending()) {
      const base = w.commitState();
      actions.push([
        {
          ...entry("Stash Selected Changes…", () => {
            if (!base || base !== w.commitState() || !changes() || w.writing() || w.pending())
              return;
            const selected = [
              ...new Map(
                shown.filter((f) => f.source !== "conflict").map((f) => [f.path, f]),
              ).values(),
            ];
            const whole = paths.filter((path) => {
              const part = w.parts().get("work:" + path);
              return (
                (w.splits().get(path)?.groups.size ?? 0) > 1 || (part && part.ids.size < part.total)
              );
            });
            w.stashAction.set({
              action: "Save",
              selection: { state: base, files: selected, whole },
            });
          }),
          disabled: !base || w.files().some((f) => f.source === "conflict"),
        },
      ]);
    }
    return menuGroups(...actions);
  }
  // 滚动容器延伸到分隔线，内容在容器内保留与工具栏相同的右边距。
  const badge = computed(() => {
    const { total, conflicts, untracked } = w.changeCount();
    return total
      ? {
          item: "Changes",
          text: total > 99 ? "99+" : String(total),
          warning: conflicts > 0,
          hint: chinese()
            ? `本地变更 ${total} · 未跟踪 ${untracked} · 冲突 ${conflicts}`
            : `${total} changed files · ${untracked} untracked · ${conflicts} conflicts`,
        }
      : undefined;
  });
  return (
    <View
      onFocusIn={() => w.diffFocused.set(false)}
      onTouchStart={() => w.diffFocused.set(false)}
      class={w.tab() === "Commit" ? "py-2 gap-1" : "py-2 gap-2"}
      style={sidebarStyle(p.width)}
    >
      <Segments
        label="Workspace"
        options={["Changes", "Branches", "Files"]}
        shortcuts={{
          Changes: shortcutLabel("changes"),
          Branches: shortcutLabel("branches"),
          Files: shortcutLabel("snapshot"),
        }}
        badge={badge()}
        value={w.tab()}
        change={(v) => w.activatePanel(v)}
      />
      <If when={w.tab() === "Files"}>
        <FilesPanel w={w} gutter={gutter} />
      </If>
      <If when={w.tab() === "Commit"}>
        <If when={!patch()}>
          <Details w={w} gutter={gutter} />
        </If>
        <If when={patch()}>
          {(request) => (
            <View class="gap-2 py-2">
              <Label bold text={t(request().action)} />
              <Label
                text={
                  request().commit.sha.slice(0, 8) +
                  " · " +
                  t("Changed files") +
                  " " +
                  request().files.length
                }
              />
              <Label
                text={
                  request()
                    .files.slice(0, 3)
                    .map((f) => f.path)
                    .join(", ") + (request().files.length > 3 ? " …" : "")
                }
              />
              <If when={request().commit.parents.length > 1}>
                <Label text={t("Relative to first parent")} />
              </If>
              <Label text={t("Apply to working tree only. No staging or commit.")} tone="muted" />
              <View class="flex-row gap-2">
                <Button label="Cancel" action={() => patch.set(null)} />
                <Button
                  primary
                  dialogKey="enter"
                  dialogKeyDisabled={!w.canNavigate()}
                  label={
                    request().action === "Revert Selected Changes"
                      ? "Revert changes"
                      : "Apply changes"
                  }
                  disabled={!!w.pending() || !!w.writing() || !w.commitState()}
                  action={() => {
                    const current = request();
                    patch.set(null);
                    void w.applySelected(current);
                  }}
                />
              </View>
            </View>
          )}
        </If>
      </If>
      <If when={w.tab() === "Branches"}>
        <Branches openLinked={p.openLinked} w={w} gutter={gutter} />
      </If>
      <If when={w.tab() === "Changes"}>
        <ConfirmDiscard w={w} />
        <If when={expansion()}>
          {(request) => (
            <View class="gap-1 p-2 rounded-md" style={{ backgroundColor: colors().canvas }}>
              <Label
                size="small"
                text={
                  chinese()
                    ? "将 " + request().count + " 个部分勾选文件改为整文件？"
                    : "Include all edits in " + request().count + " partially selected file(s)?"
                }
              />
              <View class="flex-row gap-2 justify-end">
                <Button label="Cancel" action={() => expansion.set(null)} />
                <Button
                  label="Include entire files"
                  primary
                  dialogKey="enter"
                  dialogKeyDisabled={!w.canNavigate()}
                  action={() => request().apply()}
                />
              </View>
            </View>
          )}
        </If>
        <If when={prompt()}>
          {(request) => (
            <View class="p-3 gap-2 rounded-md" style={{ backgroundColor: colors().canvas }}>
              <Label
                bold
                text={t(
                  request().kind === "Save"
                    ? "Edit Description…"
                    : request().kind === "Ignore"
                      ? "Add to .gitignore"
                      : request().kind === "Rename"
                        ? "Rename…"
                        : "Delete Changelist…",
                )}
              />
              <If when={request().kind === "Rename"}>
                <Input
                  autoFocus
                  selectTextOnFocus
                  onCompositionChange={(e) => composing.set(e.composing)}
                  accessibilityLabel="List name"
                  value={name()}
                  style={dialogField()}
                  onChange={(e) => name.set(e.value)}
                />
              </If>
              <If when={request().kind === "Save"}>
                <Input
                  multiline
                  autoFocus
                  onCompositionChange={(e) => composing.set(e.composing)}
                  accessibilityLabel="Changelist description"
                  value={name()}
                  style={{ ...dialogField(), height: 72 }}
                  onChange={(e) => name.set(e.value)}
                />
              </If>
              <If when={request().kind === "Delete"}>
                <Label
                  text={
                    t("Deleting a list returns files to Default.") +
                    " · " +
                    w.lists().assignments.filter(([, id]) => id === request().id).length
                  }
                />
              </If>
              <If when={request().kind === "Ignore"}>
                <Label
                  mono
                  text={(request().directory
                    ? [request().directory!]
                    : (request().files ?? []).map((f) => f.path)
                  )
                    .map(ignoreRule)
                    .join(", ")}
                />
              </If>
              <View class="flex-row gap-2 justify-end">
                <Button label="Cancel" action={() => prompt.set(null)} />
                <Button
                  primary
                  dialogKey={request().kind === "Save" ? "mod+enter" : "enter"}
                  dialogKeyDisabled={composing() || !w.canNavigate()}
                  label={request().kind}
                  disabled={request().kind === "Rename" && !validName()}
                  action={finish}
                />
              </View>
            </View>
          )}
        </If>
      </If>
      {/* 只复用当前仓库的虚拟列表；通过清空数据和重置键隔离工作区与只读历史。 */}
      <View
        class="flex-1"
        testID={clean() ? "changes-clean" : undefined}
        style={{ display: changes() || commit() ? "flex" : "none", flexDirection: "column" }}
      >
        <If when={reviewOn()}>
          <View class="flex-row items-center gap-1 py-1">
            <Label
              size="meta"
              grow
              text={w.fileReviews().size + " / " + reviewPaths().size + " " + t("reviewed")}
            />
            <Button
              compact
              icon="Check"
              label={reviewed() ? "Mark unreviewed" : "Mark reviewed"}
              selected={reviewed()}
              disabled={
                !w.active() ||
                !reviewPaths().has(w.active()!.path) ||
                !!w.writing() ||
                !w.commitState() ||
                w.busy().includes("Review file") ||
                w.busy().includes("Diff")
              }
              action={() => {
                const f = w.active();
                if (f) w.toggleReviewed(f);
              }}
            />
            <Button
              compact
              icon="List"
              selected={w.hideReviewed()}
              label={w.hideReviewed() ? "Show reviewed" : "Hide reviewed"}
              action={() => w.hideReviewed.set(!w.hideReviewed())}
            />
            <Button
              compact
              icon="ArrowRight"
              label="Next unreviewed file"
              disabled={!nextReview()}
              action={() => {
                const f = nextReview();
                if (f) w.reviewFile(f);
              }}
            />
          </View>
        </If>
        <FileTree
          reviewMode={
            reviewAvailable()
              ? {
                  active: w.reviewingFiles(),
                  toggle: () => w.reviewingFiles.set(!w.reviewingFiles()),
                  done: w.fileReviews(),
                  onOrder: reviewList.set,
                }
              : undefined
          }
          requestFocus={() => (changes() ? w.focusTree() : 0)}
          workViews={w.workViews}
          changeMode={
            changes() && !resolving()
              ? { disabled: !!w.writing(), toggle: () => w.setMode(!staging()) }
              : undefined
          }
          gutter={gutter}
          actions={
            commit() && !w.selectedStash() && (!w.range() || w.range()?.to)
              ? (file) => {
                  const groups = versionGroups(file);
                  const item = (id: string): MenuItem => ({
                    label: t(id),
                    destructive: id === "Restore File…",
                    onSelect: () => w.inspectVersion(file, id),
                  });
                  return menuGroups(
                    groups.comparisons.map(item),
                    groups.annotations.map(item),
                    groups.restore.map(item),
                  );
                }
              : undefined
          }
          context={changes() ? context : single() ? historyContext : undefined}
          resetKey={
            commit() && w.selectedStash()
              ? "stash:" + w.selectedStash()!.oid
              : commit()
                ? w
                    .picked()
                    .map((c) => c.sha)
                    .join(",") +
                  JSON.stringify(w.range()) +
                  String(w.tree())
                : w.tab() === "Changes"
                  ? resolving()
                    ? "resolving"
                    : staging()
                      ? "staging"
                      : "work"
                  : "hidden"
          }
          rootOnly={commit() && w.tree() ? true : undefined}
          mixed={changes() ? mixed() : undefined}
          checked={changes() && !resolving() ? checked() : undefined}
          check={changes() && !resolving() ? check : undefined}
          staging={changes() && staging()}
          samePath={changes() && staging()}
          disableCheck={
            !!w.writing() || (staging() && (!!w.pending() || w.busy().includes("Changes")))
          }
          conflictStatus={(path) => {
            w.draftVersion();
            const draft = w.mergeDrafts.get(path);
            return draft ? (draft.remaining === 0 ? t("Pending apply") : t("Draft")) : "";
          }}
          owner={(path) => owners().get(path)}
          pickList={
            changes() && !resolving() && !staging() && !w.writing()
              ? (files) => {
                  const paths = [
                    ...new Set(files.filter((f) => f.source !== "conflict").map((f) => f.path)),
                  ];
                  if (paths.length && w.canNavigate()) w.moveDialog.set({ paths });
                }
              : undefined
          }
          moveToList={
            changes() && !resolving() && !staging() && !w.writing()
              ? (paths, id) => w.moveFiles(paths, id)
              : undefined
          }
          groups={visibleGroups()}
          root={w.repo.root}
          repositoryTree={
            commit() && w.picked().length < 2 && !w.selectedStash() && !w.range()
              ? {
                  active: () => w.tree(),
                  toggle: () => {
                    w.tree.set(!w.tree());
                    w.showTab("Commit");
                  },
                }
              : undefined
          }
          error={(Menu) => w.errors.update((old) => ({ ...old, Menu }))}
          onActiveCheck={changes() && !staging() && !resolving() ? activeCheck.set : undefined}
          onReviewOrder={w.reviewOrder.set}
          revealCurrent={!!w.revealChange()}
          current={currentRow()}
          pin={
            changes()
              ? (file) => {
                  if (
                    file.source === "conflict" ||
                    file.submodule ||
                    file.status === "D" ||
                    file.path.endsWith("/")
                  )
                    return w.showFile(file);
                  w.openEditor(file.path);
                }
              : undefined
          }
          select={(f) => {
            w.showFile(f);
            if (f.listSlice) {
              const split = w.splits().get(f.path);
              const first = split?.groups.get(f.listSlice)?.[0];
              if (split && first !== undefined && split.context === w.diffOptions().context) {
                const index = segments(split.preview).findIndex((r) => r.ids.includes(first));
                if (index >= 0) w.restoreHunk.set(index);
              }
            }
          }}
          loading={w.busy().includes(changes() ? "Changes" : "Details")}
          loadError={w.errors()[changes() ? "Changes" : "Details"]}
          hidePlaceholder={clean() || (changes() && w.busy().includes("Changes"))}
          empty={
            reviewOn() && w.hideReviewed()
              ? "No unreviewed files"
              : changes()
                ? undefined
                : t(w.range() ? "No differences" : "Empty commit")
          }
        />
      </View>
      <If when={changes()}>
        <If
          when={resolving()}
          else={
            <Each of={[w.lists().active]}>
              {(id) => <Draft w={w} group={id()} groupCheck={activeCheck()} />}
            </Each>
          }
        >
          <View class="gap-1 py-2" testID="conflict-progress">
            <Label
              text={progress() + (chinese() ? " 个文件已解决" : " files resolved")}
              size="meta"
              bold
            />
            <Progress
              accessibilityLabel={progress() + (chinese() ? " 个文件已解决" : " files resolved")}
              value={
                (100 * w.resolvedFiles().size) /
                Math.max(1, w.resolvedFiles().size + conflicts().length)
              }
              trackStyle={{ height: 4, backgroundColor: colors().line }}
              indicatorStyle={{ backgroundColor: colors().positive }}
            />
          </View>
        </If>
      </If>
    </View>
  );
}

function FilesPanel(p: { w: Workbench; gutter: number }) {
  const w = p.w;
  const folders = signal(new Map<string, string[]>());
  const opened = new Set<string>();
  function expand(path: string) {
    opened.add(path);
    void w.read(
      "Folders " + path,
      (git) => git.folders(path),
      (rows) => {
        folders.update((old) => new Map(old).set(path, rows));
        for (const row of rows) {
          const child = row.slice(0, -1);
          if (opened.has(child) && !folders().has(child)) expand(child);
        }
      },
    );
  }
  // 根目录随文件列表刷新。只为展开过且仍存在的目录补读空文件夹，切换标签不重复扫描。
  effect(() => {
    w.workingFiles();
    untracked(() => {
      for (const path of opened) w.cancel("Folders " + path);
      folders.set(new Map());
      expand("");
    });
  });
  effect(() => {
    const active = w.editorPath();
    if (!active) return;
    untracked(() => {
      for (let i = active.indexOf("/"); i >= 0; i = active.indexOf("/", i + 1)) {
        const path = active.slice(0, i);
        if (!opened.has(path)) expand(path);
      }
    });
  });
  cleanup(() => {
    for (const path of opened) w.cancel("Folders " + path);
  });
  const changes = computed(() => new Map(w.files().map((f) => [f.path, f] as const)));
  const rows = computed(() => [
    ...w.workingFiles().map((f) => ({ ...f, status: changes().get(f.path)?.status ?? "" })),
    ...[...folders().values()]
      .flat()
      .map((path) => ({ source: "work" as const, status: "", path })),
  ]);
  const folderChanges = computed(() => folderSummaries(rows()));
  const shortcuts = computed(() => workingFileKeys(settings().keys));
  const menu = fileMenu(w);
  function context(row: Row) {
    return menu(row.file?.path ?? row.directory?.slice(0, -1) ?? "", !row.file);
  }
  return (
    <View testID="files-tree" class="flex-1">
      <FileTree
        rootOnly
        samePath
        revealCurrent
        revealSequence={w.revealSequence()}
        expandDirectory={expand}
        rootMenu={() => menu("", true)}
        fileKeys={[...shortcuts().values()]}
        fileKey={(row, key, mods) => {
          const path = row.file?.path ?? row.directory?.slice(0, -1);
          if (!path || w.writing() || w.fileRequest()) return;
          const combo = recorded({ key, code: "", modifiers: mods });
          const action = [...shortcuts()].find(([, binding]) => binding === combo)?.[0];
          if (action) w.fileRequest.set({ path, folder: !row.file, action });
        }}
        error={(message) => w.errors.update((e) => ({ ...e, Files: message }))}
        requestFocus={() => w.focusTree()}
        state={w.filesTree}
        gutter={p.gutter}
        root={w.repo.root}
        groups={[{ title: "Working tree", listId: "default", heading: true, files: rows() }]}
        folderChanges={folderChanges()}
        current={w.editorTabs().find((f) => f.path === w.editorPath())}
        select={(f) =>
          changes().get(f.path)?.source === "conflict"
            ? w.showInChanges(f.path)
            : w.previewFile(f.path)
        }
        pin={(f) => {
          if (changes().get(f.path)?.source !== "conflict") w.openEditor(f.path);
        }}
        context={context}
        loading={w.busy().includes("Working files")}
        loadError={w.errors()["Working files"]}
        empty={t("No files")}
      />
    </View>
  );
}
