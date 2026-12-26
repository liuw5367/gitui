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
        { id: "Rebase", label: t("Rebase current onto") },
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
  return [checkout, integrate, manage].filter((group) => group.length);
}

function refMenu(w: Workbench, ref: Ref): MenuItem[] {
  const to = { sha: ref.sha, label: ref.name };
  const choices = w.refs().filter((r) => r.kind !== "Tags" && r.full !== ref.full);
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
    { label: t("Compare with Local"), onSelect: () => w.compareBranch({ from: to, to: null }) },
    ...(choices.length
      ? [
          {
            label: t("Compare from branch"),
            submenu: choices.map((r) => ({
              label: r.name,
              onSelect: () => w.compareBranch({ from: { sha: r.sha, label: r.name }, to }),
            })),
          },
        ]
      : []),
  ];
  return [
    ...comparison,
    separator,
    ...grouped(
      options(ref, w.remotes()).map((group) =>
        group.map(({ id, ...item }) => ({ ...item, onSelect: () => w.request(id, ref) })),
      ),
    ),
  ];
}

function commitRefs(w: Workbench, sha: string): MenuItem[] {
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
          submenu: refMenu(w, ref),
        })),
    ),
  );
}

export function context(w: Workbench, target: Target, e: ContextMenuEvent) {
  if (w.writing() || w.pending()) return;
  const show = (items: Parameters<typeof Menu.popup>[0]) => {
    void Menu.popup(items, e.pagePosition).catch((err) =>
      w.errors.update((old) => ({ ...old, Menu: String(err) })),
    );
  };
  if (target.kind !== "Commit") return show(refMenu(w, target));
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
  const action = (id: Action, label: string) => ({ label, onSelect: () => w.request(id, target) });
  const refs = commitRefs(w, target.sha);
  show([
    ...refs,
    refs.length > 0 && separator,
    commits.length > 0 &&
      picked.length > 0 &&
      !picked.some((c) => c.sha === target.sha) && {
        label: t("Add to selection"),
        onSelect: () => w.select(commits[0], { platform: true, shift: false }),
      },
    action("Create", t("New branch")),
    action("Tag", t("New tag")),
    separator,
    action("Cherry-pick", t("Cherry-pick")),
    action("Detach", t("Checkout commit")),
    action("Merge", t("Merge into current")),
    action("Rebase", t("Rebase current onto")),
    separator,
    {
      label: t("Revert Commit"),
      disabled: !w.current(),
      onSelect: () => w.request("Revert", target),
    },
    {
      label: t("Reset to This Commit"),
      disabled: !w.current(),
      submenu: resetModes.map((mode) => action(mode.action, t(mode.label))),
    },
    separator,
    { label: t("Edit commit message"), onSelect: () => rewrite("Edit message") },
    multiple && { label: t("Squash commits"), onSelect: () => rewrite("Squash") },
    { label: t("Interactive rebase"), onSelect: () => rewrite("Interactive rebase") },
    w.undo()?.sha === target.sha && {
      label: t("Undo last rewrite"),
      onSelect: () => w.restoring.set(true),
    },
  ]);
}
