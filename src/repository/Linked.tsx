import { Check } from "../ui/Check";
import { repositoryKey } from "../platform";
import { pickerEscape } from "../ui/listNavigation";
import { cleanup, computed, effect, signal, Text, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Field, FieldLabel, Input } from "nsh-ui";
import { changeLinked, submodules, worktrees, type LinkedAction } from "../git/linked";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Button, Hint, Label } from "../ui/Controls";
import { Selectable, useCopy } from "../ui/Copy";
import { Heading, surface, shade, footer } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function LinkedGroups(p: {
  w: Workbench;
  open: (path: string) => void;
  query: string;
  toggle: (name: string) => void;
}) {
  const w = p.w,
    copy = useCopy();
  const trees = signal<Awaited<ReturnType<typeof worktrees>>>([]);
  const modules = signal<Awaited<ReturnType<typeof submodules>>>([]);
  effect(() => {
    void w.refs();
    void w.read("Worktrees", worktrees, trees.set);
    void w.read("Submodules", submodules, modules.set);
  });
  cleanup(() => {
    w.cancel("Worktrees");
    w.cancel("Submodules");
  });
  const groups = computed<
    {
      title: string;
      rows: {
        name: string;
        path: string;
        status: string;
        disabled: boolean;
        tree: import("../git/linked").Worktree | null;
        action: LinkedAction | null;
      }[];
    }[]
  >(() => {
    const term = p.query.trim().toLowerCase();
    const filter = (row: { name: string; path: string }) =>
      !term || row.name.toLowerCase().includes(term) || row.path.toLowerCase().includes(term);
    return [
      {
        title: "Worktrees",
        rows: trees()
          .map((tree) => ({
            name: tree.branch || tree.path.split("/").pop() || tree.path,
            path: tree.path,
            status: tree.missing
              ? "Missing"
              : tree.locked
                ? "Locked"
                : !tree.branch
                  ? tree.head.slice(0, 8)
                  : "",
            disabled: tree.missing,
            tree,
            action:
              !tree.main &&
              !tree.missing &&
              !tree.locked &&
              repositoryKey(tree.path) !== repositoryKey(w.repo.root)
                ? ({ kind: "Remove worktree", tree } as const)
                : null,
          }))
          .filter(filter),
      },
      {
        title: "Submodules",
        rows: modules()
          .map((m) => ({
            name: m.path,
            path: w.repo.root + "/" + m.path,
            status: m.oid ? m.oid.slice(0, 8) : "Conflict",
            disabled: false,
            tree: null,
            action: m.oid ? ({ kind: "Initialize or update", ...m } as const) : null,
          }))
          .filter(filter),
      },
    ];
  });
  return (
    <Each of={groups()}>
      {(group) => {
        const title = group().title;
        const isTree = title === "Worktrees";
        const expanded = () => !!p.query.trim() || !w.closedGroups().has(title);
        return (
          <If when={group().rows.length > 0 || (isTree && !p.query.trim())}>
            <View class="flex-row items-center">
              <View
                class="flex-1 flex-row items-center gap-1 py-2"
                role="button"
                focusable
                accessibilityLabel={title}
                onPress={() => p.toggle(title)}
              >
                <Icon
                  name={expanded() ? "ChevronDown" : "ChevronRight"}
                  color={colors().muted}
                  size={13}
                />
                <Label
                  text={t(title) + " · " + group().rows.length}
                  tone="muted"
                  size="meta"
                  bold
                />
              </View>
              <If when={isTree}>
                <Button
                  compact
                  icon="Plus"
                  label="New worktree"
                  disabled={!w.headSha() || !!w.writing()}
                  action={() => w.linkedDialog.set({ kind: "New worktree" })}
                />
              </If>
            </View>
            <If when={expanded()}>
              <Each of={group().rows}>
                {(row) => {
                  const current = () => repositoryKey(row().path) === repositoryKey(w.repo.root);
                  const open = () => {
                    if (!row().disabled && !current() && !w.writing()) p.open(row().path);
                  };
                  return (
                    <View
                      role="button"
                      focusable
                      accessibilityLabel={"Open " + title + " " + row().name}
                      tooltip={<Hint literal label={row().path} />}
                      class="flex-row gap-1 items-center px-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                      style={{
                        height: 24,
                        backgroundColor: current() ? colors().selected : undefined,
                      }}
                      onPress={open}
                      onContextMenu={(e) => {
                        const { action, path, tree, disabled } = row();
                        const menu: MenuItem[] = [
                          {
                            label: t("Open"),
                            disabled: disabled || current() || !!w.writing(),
                            onSelect: open,
                          },
                          { label: t("Copy path"), onSelect: () => void copy(path) },
                        ];
                        if (tree?.head)
                          menu.push({
                            label: t("Show in History"),
                            onSelect: () => w.jump(tree.head),
                          });
                        if (action)
                          menu.push({
                            label: t(action.kind) + "…",
                            disabled: !!w.writing(),
                            onSelect: () => w.linkedDialog.set(action),
                          });
                        void Menu.popup(menu, e.pagePosition).catch((error) =>
                          w.errors.update((old) => ({ ...old, Menu: String(error) })),
                        );
                      }}
                    >
                      <View style={{ width: 12 }} />
                      <Icon
                        name={isTree ? "GitBranch" : "FolderGit2"}
                        size={14}
                        color={colors().accent}
                      />
                      <Label text={row().name} grow size="meta" />
                      <If when={!!row().status}>
                        <Label text={t(row().status)} size="meta" tone="muted" />
                      </If>
                      <If when={current()}>
                        <Icon name="Check" size={13} color={colors().accent} />
                      </If>
                    </View>
                  );
                }}
              </Each>
            </If>
          </If>
        );
      }}
    </Each>
  );
}

export function LinkedDialog(p: { w: Workbench; request: LinkedAction }) {
  const w = p.w,
    request = p.request,
    create = request.kind === "New worktree";
  const branch = signal(request.kind === "New worktree" ? (request.branch ?? "") : ""),
    location = signal("");
  const openAfter = signal(false);
  const suggestion = () => w.repo.root + "-" + (branch().trim().split("/").join("-") || "topic");
  const existing = () =>
    w.refs().some((ref) => ref.kind === "Local" && ref.name === branch().trim());
  const close = () => w.linkedDialog.set(null);
  const composing = pickerEscape(close);
  const disabled = () =>
    !!w.writing() ||
    w.busy().includes("Changes") ||
    (create && (!branch().trim() || !location().trim()));
  function submit() {
    if (disabled()) return;
    const name = branch().trim(),
      path = location();
    close();
    const action = request.kind === "New worktree" ? { ...request, existing: existing() } : request;
    const open = create && openAfter();
    let created = false;
    void w
      .write(
        request.kind,
        async (git) => {
          await changeLinked(git, action, name, path);
          created = true;
        },
        true,
      )
      .then(() => {
        if (created && open) w.openLinked?.(path);
      });
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View class="absolute self-center gap-3 shadow-lg" style={{ ...surface(), width: 450 }}>
        <Heading icon="FolderGit2" text={t(request.kind)} />
        {request.kind === "New worktree" ? (
          <>
            <Field class="gap-1">
              <FieldLabel>
                {t(existing() ? "Existing local branch" : "New branch from HEAD")}
              </FieldLabel>
              <Input
                autoFocus
                onCompositionChange={(e) => composing.set(e.composing)}
                accessibilityLabel="Worktree branch"
                value={branch()}
                onChange={(e) => branch.set(e.value)}
              />
            </Field>
            <Field class="gap-1">
              <FieldLabel>{t("Absolute directory path")}</FieldLabel>
              <Input
                onCompositionChange={(e) => composing.set(e.composing)}
                accessibilityLabel="Worktree path"
                placeholder={suggestion()}
                value={location()}
                onChange={(e) => location.set(e.value)}
              />
            </Field>
            <View class="flex-row items-center gap-2">
              <Button
                small
                label="Use suggested path"
                disabled={!branch().trim() || location() === suggestion()}
                action={() => location.set(suggestion())}
              />
              <Check
                small
                label="Open after creation"
                checked={openAfter()}
                action={() => openAfter.set(!openAfter())}
              />
            </View>
          </>
        ) : (
          <>
            <Selectable>
              <Text style={{ color: colors().ink }}>
                {request.kind === "Remove worktree"
                  ? request.tree.path
                  : request.path + " · " + request.oid.slice(0, 8)}
              </Text>
            </Selectable>
            <Label
              text={t(
                request.kind === "Remove worktree"
                  ? "Delete the worktree directory and keep the branch?"
                  : "Check out the recorded commit from a trusted submodule?",
              )}
              size="meta"
            />
          </>
        )}
        <View class="flex-row justify-end items-center gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            primary
            dialogKey="enter"
            dialogKeyDisabled={composing()}
            label={create ? "Create" : request.kind === "Remove worktree" ? "Remove" : "Update"}
            disabled={disabled()}
            action={submit}
          />
        </View>
      </View>
    </>
  );
}
