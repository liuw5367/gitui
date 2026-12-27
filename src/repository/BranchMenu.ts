import { shortSha } from "../git/parse";
import { t } from "../settings/i18n";
import { Menu, type MenuItem } from "nsh/desktop";
import type { Ref } from "../git/refs";
import { refDestinations } from "../git/sync";
import type { ContextMenuEvent } from "nsh/types";
import { resetModes, type Action, type Target } from "../git/branches";
import type { Workbench } from "./workbench";

const separator = { type: "separator" } as const;
type Option = { id: Action; label: string; disabled?: boolean };

function grouped<T>(groups: T[][]): (T | typeof separator)[] {
  return groups
    .filter((group) => group.length)
    .flatMap((group, i) => (i ? [separator, ...group] : group));
}

export function options(target: Ref, remotes: string[]): Option[][] {
  const checkout: Option[] =
    target.kind === "Local"
      ? target.current
        ? []
        : [{ id: "Switch", label: t("Switch") }]
      : target.kind === "Remotes"
        ? [{ id: "Track", label: t("Checkout tracking branch") }]
        : [{ id: "Detach", label: t("Checkout commit") }];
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
      label: t(target.kind === "Tags" ? "Delete local tag" : "Delete remote branch"),
      disabled: target.kind === "Remotes" && !refDestinations(target, remotes).length,
    });
  }
  checkout.push({ id: "Create", label: t("New branch") });
  return [checkout, integrate, manage].filter((group) => group.length);
}

type Copy = (text: string) => void;
export function refMenu(w: Workbench, ref: Ref, copy: Copy): MenuItem[] {
  const busy = !!w.writing() || !!w.pending();
  const to = { sha: ref.sha, label: ref.name };

  const comparison: MenuItem[] = [
    ...(w.headSha()
      ? [
          {
            label: t("Compare with HEAD"),
            onSelect: () =>
              w.compareBranch({ from: { sha: w.headSha(), label: w.head() || "HEAD" }, to }),
          },
        ]
      : []),
    {
      label: t("Compare with Working Tree"),
      onSelect: () => w.compareBranch({ from: to, to: null }),
    },
    { label: t("Compare from branch"), onSelect: () => w.dialog.set({ compareTo: ref }) },
  ];
  return [
    ...(ref.kind === "Tags"
      ? [
          {
            label: t("Show Tag Details"),
            onSelect: () => {
              w.dialog.set(null);
              w.tagDetails.set(ref);
            },
          },
        ]
      : []),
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
    ...comparison,
    separator,
    ...grouped(
      options(ref, w.remotes()).map((group) =>
        group.map(({ id, ...item }) => ({
          ...item,
          disabled:
            busy || item.disabled || (!!ref.worktree && (id === "Switch" || id === "Delete")),
          onSelect: () => w.request(id, ref),
        })),
      ),
    ),
    separator,
    {
      label: t("Show in History"),
      onSelect: () => {
        if (!w.refs().some((r) => r.full === ref.full)) return;
        w.branches.set([ref.full]);
        w.applyFilters();
      },
    },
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
  ];
}

function commitRefs(w: Workbench, sha: string, copy: Copy): MenuItem[] {
  const refs = w.refs().filter((ref) => ref.sha === sha);
  const counts = new Map<string, number>();
  for (const ref of refs) counts.set(ref.name, (counts.get(ref.name) ?? 0) + 1);
  return grouped(
    (["Local", "Remotes", "Tags"] as const).map((kind) =>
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
  show([
    multiple &&
      picked.length === 2 && {
        label: t("Compare Selected Revisions"),
        onSelect: () => w.compare({ from: endpoint(picked[1].sha), to: endpoint(picked[0].sha) }),
      },
    !multiple && {
      label: t("Compare with Working Tree"),
      onSelect: () => w.compareBranch({ from: endpoint(target.sha), to: null }),
    },
    !multiple &&
      commits.length > 0 && {
        label: t("Show Repository at Revision"),
        onSelect: () => {
          w.select(commits[0]);
          w.tree.set(true);
          w.showTab("Commit");
        },
      },
    ...refs,
    refs.length > 0 && separator,
    commits.length > 0 &&
      picked.length > 0 &&
      !picked.some((c) => c.sha === target.sha) && {
        label: t("Add to selection"),
        onSelect: () => w.select(commits[0], { platform: true, shift: false }),
      },
    ...(multiple
      ? [
          action("Cherry-pick", t("Cherry-Pick")),
          { label: t("Squash Commits…"), disabled: busy, onSelect: () => rewrite("Squash") },
          separator,
        ]
      : [
          action("Create", t("New branch")),
          action("Tag", t("New tag")),
          separator,
          action("Cherry-pick", t("Cherry-Pick")),
          action("Detach", t("Checkout commit")),
          action("Merge", t("Merge into current")),
          action("Rebase", t("Rebase current onto selected")),
          separator,
          {
            label: t("Revert Commit"),
            disabled: busy || !w.current(),
            onSelect: () => w.request("Revert", target),
          },
          {
            label: t("Reset to This Commit"),
            disabled: busy || !w.current(),
            submenu: resetModes.map((mode) => action(mode.action, t(mode.label))),
          },
          separator,
          {
            label: t("Edit Commit Message…"),
            disabled: busy,
            onSelect: () => rewrite("Edit message"),
          },
          {
            label: t("Interactive Rebase…"),
            disabled: busy,
            onSelect: () => rewrite("Interactive rebase"),
          },
          separator,
        ]),
    {
      label: t(multiple ? "Copy Commit Hashes" : "Copy Commit Hash"),
      onSelect: () => copy(multiple ? selected.map((c) => c.sha).join("\n") : target.sha),
    },
    !multiple && { label: t("Copy Short Commit Hash"), onSelect: () => copy(shortSha(target.sha)) },
    {
      label: t(multiple ? "Copy Commit Messages" : "Copy commit message"),
      onSelect: () => {
        const ids = multiple ? selected.map((c) => c.sha) : [target.sha];
        void w.read(
          "Copy commit message",
          (git) =>
            git.run([
              "log",
              "--no-show-signature",
              "--no-walk=unsorted",
              "--format=%B",
              ...ids,
              "--",
            ]),
          (text) => copy(text.trimEnd()),
        );
      },
    },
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
    !multiple &&
      w.undo()?.sha === target.sha && {
        label: t("Undo Last History Rewrite…"),
        disabled: busy,
        onSelect: () => w.restoring.set(true),
      },
  ]);
}
