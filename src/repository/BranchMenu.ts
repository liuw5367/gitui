import type { ReflogEntry } from "../git/reflog";
import { menuGroups } from "../ui/menu";
import { shortSha } from "../git/parse";
import { t } from "../settings/i18n";
import { Menu, type MenuItem } from "nsh/desktop";
import type { Ref } from "../git/refs";
import { refDestinations } from "../git/sync";
import type { ContextMenuEvent } from "nsh/types";
import { resetModes, type Action, type Target } from "../git/branches";
import type { Workbench } from "./workbench";

type Option = { id: Action; label: string; disabled?: boolean; destructive?: boolean };

export function options(target: Ref, remotes: string[], busy = false) {
  const checkout: Option[] =
    target.kind === "Local"
      ? target.current
        ? []
        : [{ id: "Switch", label: t("Switch") }]
      : target.kind === "Remotes"
        ? [{ id: "Track", label: t("Create Tracking Branch") }]
        : [{ id: "Detach", label: t("Check Out Detached HEAD") }];
  const integrate: Option[] = target.current
    ? []
    : [
        { id: "Merge", label: t("Merge into current") },
        { id: "Rebase", label: t("Rebase current onto selected") },
      ];
  const manage: Option[] = [];
  if (target.kind !== "Remotes")
    manage.push({
      id: "Push ref",
      label: t(target.kind === "Tags" ? "Push tag" : "Push branch"),
      disabled: !refDestinations(target, remotes).length,
    });
  if (target.kind === "Local") {
    manage.push({ id: "Rename", label: t("Rename branch") });
    if (!target.current) manage.push({ id: "Delete", label: t("Delete branch") });
  } else {
    manage.push({
      id: target.kind === "Tags" ? "Delete tag" : "Delete remote branch",
      label: t(target.kind === "Tags" ? "Delete tag" : "Delete remote branch"),
      disabled: target.kind === "Remotes" && !refDestinations(target, remotes).length,
    });
  }
  checkout.push({ id: "Create", label: t("New branch") });
  // 分支切换器和右键菜单共用同一套可用性，其他工作树正在使用的分支不能切换或删除。
  const shape = (item: Option) => ({
    ...item,
    disabled:
      busy ||
      !!item.disabled ||
      (!!target.worktree && (item.id === "Switch" || item.id === "Delete")),
    destructive:
      item.id === "Delete" || item.id === "Delete tag" || item.id === "Delete remote branch",
  });
  const management = manage.map(shape);
  return [
    checkout.map(shape),
    integrate.map(shape),
    management.filter((i) => !i.destructive),
    management.filter((i) => i.destructive),
  ] as const;
}

type Copy = (text: string) => void;
export function refMenu(w: Workbench, ref: Ref, copy: Copy): MenuItem[] {
  const busy = !!w.writing() || !!w.pending();
  const to = { sha: ref.sha, label: ref.name };

  function compare(from: typeof to, destination: typeof to | null) {
    w.dialog.set(null);
    w.compareBranch({ from, to: destination });
  }
  const comparison: MenuItem[] = [
    {
      label: t("Compare Revisions…"),
      disabled: busy,
      onSelect: () => w.compareRevisions(ref.full),
    },
    ...(w.headSha()
      ? [
          {
            label: t("Compare with HEAD"),
            onSelect: () => compare({ sha: w.headSha(), label: w.head() || "HEAD" }, to),
          },
        ]
      : []),
    {
      label: t("Compare with Working Tree"),
      onSelect: () => compare(to, null),
    },
    {
      label: t("Compare from Branch or Tag") + "…",
      onSelect: () => w.dialog.set({ compareTo: ref }),
    },
  ];
  const copying: MenuItem[] = menuGroups([
    {
      label: t(ref.kind === "Tags" ? "Copy Tag Name" : "Copy Branch Name"),
      onSelect: () => copy(ref.name),
    },
    ...(ref.kind === "Remotes"
      ? [
          {
            label: t("Copy Short Branch Name"),
            onSelect: () => copy(ref.name.slice(ref.name.indexOf("/") + 1)),
          },
        ]
      : []),
    ...(ref.kind === "Tags"
      ? [{ label: t("Copy Commit Hash"), onSelect: () => copy(ref.sha) }]
      : []),
    { label: t("Copy reference"), onSelect: () => copy(ref.full) },
  ]);
  const [checkout, integrate, manage, remove] = options(ref, w.remotes(), busy).map((group) =>
    group.map(({ id, ...item }) => ({ ...item, onSelect: () => w.request(id, ref) })),
  );
  return menuGroups(
    [
      ...(ref.kind === "Tags"
        ? [
            {
              label: t("Show Tag Details"),
              disabled: !!w.writing(),
              onSelect: () => {
                w.dialog.set(null);
                w.tagDetails.set(ref);
              },
            },
          ]
        : []),
      ...checkout,
      ...(ref.kind === "Local"
        ? [
            ref.worktree && !ref.current
              ? {
                  label: t("Open worktree"),
                  disabled: !!w.writing(),
                  onSelect: () => {
                    w.dialog.set(null);
                    w.openLinked?.(ref.worktree!);
                  },
                }
              : {
                  label: t("New worktree"),
                  disabled: busy,
                  onSelect: () => {
                    w.dialog.set(null);
                    w.linkedDialog.set({
                      kind: "New worktree",
                      branch: ref.current ? undefined : ref.name,
                    });
                  },
                },
          ]
        : []),
    ],
    [
      {
        label: t("Show in History"),
        disabled: !!w.writing(),
        onSelect: () => {
          w.dialog.set(null);
          w.showRefHistory(ref.full);
        },
      },
      {
        label: t("Compare"),
        submenu: comparison,
      },
    ],
    integrate,
    manage,
    [
      {
        label: t("Copy"),
        submenu: copying,
      },
    ],
    remove,
  );
}

function commitRefs(w: Workbench, sha: string, copy: Copy): MenuItem[] {
  const refs = w.refs().filter((ref) => ref.sha === sha);
  const counts = new Map<string, number>();
  for (const ref of refs) counts.set(ref.name, (counts.get(ref.name) ?? 0) + 1);
  return menuGroups(
    ...(["Local", "Remotes", "Tags"] as const).map((kind) =>
      refs
        .filter((ref) => ref.kind === kind)
        .map((ref) => ({
          label: (counts.get(ref.name) ?? 0) > 1 ? ref.name + " · " + t(kind) : ref.name,
          symbol: kind === "Local" ? "arrow.triangle.branch" : kind === "Remotes" ? "cloud" : "tag",
          submenu: refMenu(w, ref, copy),
        })),
    ),
  );
}

function copyMessages(w: Workbench, ids: string[], copy: Copy) {
  void w.read(
    "Copy commit message",
    (git) =>
      git.run(["log", "--no-show-signature", "--no-walk=unsorted", "--format=%B", ...ids, "--"]),
    (text) => copy(text.trimEnd()),
  );
}

export function reflogMenu(w: Workbench, entry: ReflogEntry, copy: Copy) {
  const { commit, id, message } = entry;
  const target: Target = { kind: "Commit", name: id, sha: commit.sha, current: false, commit };
  const busy = !!w.writing() || !!w.pending();
  const action = (key: Action, label: string, branch = false) => ({
    label: t(label),
    disabled: busy || (branch && !w.current()),
    onSelect: () => w.request(key, target, key === "Create" ? false : undefined, true),
  });
  return menuGroups(
    [action("Create", "New branch"), action("Tag", "New tag")],
    [
      action("Detach", "Check Out Detached HEAD"),
      action("Cherry-pick", "Cherry-Pick", true),
      action("Revert", "Revert Commit", true),
      {
        label: t("Reset to This Commit"),
        disabled: busy || !w.current(),
        submenu: resetModes.map((mode) => ({
          ...action(mode.action, mode.label, true),
          destructive: mode.action === "Reset hard",
        })),
      },
    ],
    [
      {
        label: t("Show in History"),
        disabled: busy,
        onSelect: () => {
          w.showReflog(false);
          w.jump(commit.sha);
        },
      },
    ],
    [
      { label: t("Copy Commit Hash"), onSelect: () => copy(commit.sha) },
      { label: t("Copy Reflog Selector"), onSelect: () => copy(id) },
      { label: t("Copy Reflog Message"), onSelect: () => copy(message) },
      { label: t("Copy commit message"), onSelect: () => copyMessages(w, [commit.sha], copy) },
    ],
  );
}

export function context(w: Workbench, target: Target, e: ContextMenuEvent, copy: Copy) {
  const busy = !!w.writing() || !!w.pending();
  const show = (items: Parameters<typeof Menu.popup>[0]) => {
    void Menu.popup(items, e.pagePosition).catch((err) =>
      w.errors.update((old) => ({ ...old, Menu: String(err) })),
    );
  };
  if (target.kind !== "Commit") return show(refMenu(w, target, copy));
  const commits = w.history().filter((c) => c.sha === target.sha);
  const picked = w.picked();
  const multiple = picked.length > 1 && picked.some((c) => c.sha === target.sha);
  const rewrite = (mode: "Edit message" | "Squash" | "Interactive rebase") =>
    w.rewrite.set({
      mode,
      head: w.head(),
      sha: w.headSha(),
      ref: w.current(),
      selected: mode === "Squash" ? [...picked].reverse() : commits,
    });
  const action = (id: Action, label: string) => ({
    label,
    disabled: busy,
    onSelect: () => w.request(id, target),
  });
  const refs = multiple ? [] : commitRefs(w, target.sha, copy);
  const endpoint = (sha: string) => ({ sha, label: shortSha(sha) });
  const selected = multiple ? picked : commits;
  const children =
    multiple || w.fileScope() ? [] : w.history().filter((c) => c.parents.includes(target.sha));
  const comparison: MenuItem[] = menuGroups([
    !multiple && {
      label: t("Compare Revisions…"),
      disabled: busy,
      onSelect: () => w.compareRevisions(target.sha),
    },
    multiple
      ? picked.length === 2 && {
          label: t("Compare Selected Revisions"),
          onSelect: () => w.compare({ from: endpoint(picked[1].sha), to: endpoint(picked[0].sha) }),
        }
      : {
          label: t("Compare with Working Tree"),
          onSelect: () => w.compareBranch({ from: endpoint(target.sha), to: null }),
        },
  ]);
  const copying: MenuItem[] = menuGroups([
    {
      label: t(multiple ? "Copy Commit Hashes" : "Copy Commit Hash"),
      onSelect: () => copy(multiple ? selected.map((c) => c.sha).join("\n") : target.sha),
    },
    !multiple && {
      label: t("Copy Short Commit Hash"),
      onSelect: () => copy(shortSha(target.sha)),
    },
    {
      label: t(multiple ? "Copy Commit Messages" : "Copy commit message"),
      onSelect: () => {
        const ids = multiple ? selected.map((c) => c.sha) : [target.sha];
        copyMessages(w, ids, copy);
      },
    },
  ]);
  if (!commits.length) return;
  show(
    menuGroups(
      refs,
      [
        !multiple && action("Create", t("New branch")),
        !multiple && action("Tag", t("New tag")),
        !multiple && action("Detach", t("Check Out Detached HEAD")),
      ],
      [
        !multiple &&
          target.sha === w.headSha() &&
          !!w.current() && {
            label: t("Undo Last Commit") + "…",
            disabled: busy || !!w.pending(),
            onSelect: () => {
              const branch = w.current()?.full;
              if (branch) w.undoTarget.set({ sha: target.sha, branch });
            },
          },
        action("Cherry-pick", t("Cherry-Pick")),
        !multiple && action("Merge", t("Merge into current")),
        !multiple && action("Rebase", t("Rebase current onto selected")),
        !multiple && {
          label: t("Revert Commit"),
          disabled: busy || !w.current(),
          onSelect: () => w.request("Revert", target),
        },
      ],
      [
        multiple && {
          label: t("Squash Commits…"),
          disabled: busy,
          onSelect: () => rewrite("Squash"),
        },
        !multiple && {
          label: t("Edit Commit Message…"),
          disabled: busy,
          onSelect: () => rewrite("Edit message"),
        },
        !multiple && {
          label: t("Interactive Rebase…"),
          disabled: busy,
          onSelect: () => rewrite("Interactive rebase"),
        },
        !multiple &&
          w.undo()?.sha === target.sha && {
            label: t("Undo Last History Rewrite…"),
            disabled: busy,
            onSelect: () => w.restoring.set(true),
          },
      ],
      [
        !multiple && {
          label: t("Reset to This Commit"),
          disabled: busy || !w.current(),
          submenu: resetModes.map((mode) => ({
            ...action(mode.action, t(mode.label)),
            destructive: mode.action === "Reset hard",
          })),
        },
      ],
      [
        comparison.length > 0 && {
          label: t("Compare"),
          submenu: comparison,
        },
        !multiple && {
          label: t("Show Repository at Revision"),
          disabled: !!w.writing(),
          onSelect: () => {
            w.select(commits[0]);
            w.tree.set(true);
            w.showTab("Commit");
          },
        },
        picked.length > 0 &&
          !picked.some((c) => c.sha === target.sha) && {
            label: t("Add to selection"),
            onSelect: () => w.select(commits[0], { platform: true, shift: false }),
          },
      ],
      [
        ...(multiple ? [] : (commits[0]?.parents ?? [])).map((sha, i) => ({
          label: t("Parent") + " " + (i + 1) + " · " + shortSha(sha),
          onSelect: () => {
            if (w.historyIndex(target.sha) >= 0) w.followCommit(sha);
          },
        })),
        children.length > 0 && {
          label: t("Loaded children") + " · " + children.length,
          submenu: children.map((c) => ({
            label: shortSha(c.sha) + " · " + c.title.slice(0, 56),
            onSelect: () => {
              if (w.historyIndex(target.sha) >= 0) w.followCommit(c.sha);
            },
          })),
        },
      ],
      [
        {
          label: t("Copy"),
          submenu: copying,
        },
      ],
    ),
  );
}
