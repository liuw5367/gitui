import { versionActions } from "./VersionView";
import type { MenuItem } from "nsh/desktop";
import { changeFiles } from "../git/write";
import type { Change } from "../git/parse";
import { identity } from "../ui/files/tree";
import { t } from "../settings/i18n";
import { FileActions, ConfirmDiscard } from "./FileActions";
import { ListManager } from "./ListManager";
import { Draft } from "./Draft";
import { Details } from "./Details";
import { Branches } from "./Branches";
import { computed, signal, View } from "nsh";
import { colors, type } from "../design/theme";
import { Label, Button, Segments } from "../ui/Controls";
import { FileTree } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

export function Panel(p: { w: Workbench; width: number }) {
  const manage = signal(false);
  const w = p.w;
  const changes = () => w.tab() === "Changes" && !manage() && !w.discard().length;
  const commit = () => w.tab() === "Commit" && w.selected();
  const groups = computed(() =>
    changes()
      ? w.groups()
      : commit()
        ? (w.detail().groups ?? [
            { title: w.tree() ? "Repository files" : "Changed files", files: w.detail().files },
          ])
        : [],
  );
  const mixed = () =>
    new Set([...w.parts()].filter(([, p]) => p.ids.size < p.total).map(([id]) => id));
  function check(ids: Set<string>, touched: string[]) {
    if (changes() && !w.writing()) w.checkFiles(ids, touched);
  }
  function context(file: Change | undefined, files: Change[]): MenuItem[] {
    if (!changes() || w.writing() || !files.length || file?.source === "conflict") return [];
    const ids = files.filter((f) => f.source !== "conflict").map(identity);
    const clear = ids.every((id) => w.checked().has(id) && !mixed().has(id));
    const paths = [...new Set(files.filter((f) => f.source !== "conflict").map((f) => f.path))];
    const lists = w.lists().lists;
    const stage = files.filter((f) => f.source === "work" || f.source === "untracked");
    const unstage = files.filter((f) => f.source === "index");
    const reset = files.filter((f) => f.source === "work" && ["M", "D", "T"].includes(f.status));
    const fresh = files.filter((f) => f.source === "untracked");
    function confirm(action: "Reset" | "Delete", selection: Change[]) {
      if (changes() && !w.pending() && !w.writing()) {
        w.discardAction.set(action);
        w.discard.set(selection);
      }
    }
    function write(action: "Stage" | "Unstage", selection: Change[]) {
      if (changes() && !w.pending())
        void w.write(
          action,
          async (git) => {
            await changeFiles(git, selection, action);
          },
          true,
        );
    }
    return [
      ...(!w.lists().staging
        ? [
            {
              label: t(clear ? "Exclude" : "Include") + " · " + ids.length,
              onSelect: () => {
                const next = new Set(w.checked());
                for (const id of ids)
                  if (clear) next.delete(id);
                  else next.add(id);
                check(next, ids);
              },
            },
          ]
        : []),
      ...(w.lists().staging && !w.pending() && (stage.length || unstage.length)
        ? [
            { type: "separator" } as const,
            ...(stage.length
              ? [
                  {
                    label: t("Stage") + " · " + stage.length,
                    onSelect: () => write("Stage", stage),
                  },
                ]
              : []),
            ...(unstage.length
              ? [
                  {
                    label: t("Unstage") + " · " + unstage.length,
                    onSelect: () => write("Unstage", unstage),
                  },
                ]
              : []),
          ]
        : []),
      ...(!w.lists().staging ? lists : []).map((list) => ({
        label:
          t("Move to") +
          " " +
          (list.id === "default" && list.title === "Default Changelist"
            ? t(list.title)
            : list.title) +
          " · " +
          paths.length,
        onSelect: () => {
          if (changes()) w.moveFiles(paths, list.id);
        },
      })),
      ...(!w.pending() && file && (fresh.length || reset.length)
        ? [
            { type: "separator" } as const,
            ...(fresh.length
              ? [{ label: t("Delete"), onSelect: () => confirm("Delete", fresh) }]
              : []),
            ...(reset.length
              ? [{ label: t("Reset"), onSelect: () => confirm("Reset", reset) }]
              : []),
          ]
        : []),
      ...(file
        ? [
            { type: "separator" } as const,
            {
              label: t("File history"),
              onSelect: () => {
                if (changes()) w.follow(file);
              },
            },
          ]
        : []),
    ];
  }
  // 滚动容器延伸到分隔线，内容在容器内保留与工具栏相同的右边距。
  const gutter = 12;
  return (
    <View
      class="py-2 gap-2"
      style={{ width: p.width, paddingHorizontal: gutter, backgroundColor: colors().sidebar }}
    >
      <Segments
        label="Workspace"
        options={["Changes", "Branches", "Commit"]}
        value={w.tab()}
        change={(v) => w.showTab(v)}
        disabled={w.selected() ? undefined : "Commit"}
      />
      <If when={w.tab() === "Commit"}>
        <Details w={w} gutter={gutter} />
      </If>
      <If when={w.tab() === "Branches"}>
        <Branches w={w} gutter={gutter} />
      </If>
      <If when={w.tab() === "Changes"}>
        <ConfirmDiscard w={w} />
        <If when={!w.discard().length}>
          <View class="flex-row items-center">
            <Label
              text={t(
                manage() ? "Manage lists" : w.lists().staging ? "Git Staging Area" : "Changelists",
              )}
              bold
              grow
            />
            <If when={!manage() && !w.lists().staging}>
              <FileActions w={w} />
            </If>
            <Button
              compact
              icon={manage() ? "X" : "Settings2"}
              label="Manage lists"
              disabled={!!w.writing()}
              action={() => manage.set(!manage())}
            />
            <If when={!manage()}>
              <Button
                compact={p.width < 24 + 20 * type.body}
                icon="Layers"
                label={w.lists().staging ? "Changelists" : "Staging"}
                action={() => w.setMode(!w.lists().staging)}
              />
            </If>
          </View>
          <If when={manage()}>
            <ListManager w={w} gutter={gutter} close={() => manage.set(false)} />
          </If>
        </If>
      </If>
      {/* 只复用当前仓库的虚拟列表；通过清空数据和重置键隔离工作区与只读历史。 */}
      <View
        class="flex-1"
        style={{ display: changes() || commit() ? "flex" : "none", flexDirection: "column" }}
      >
        <FileTree
          gutter={gutter}
          actions={commit() && !w.selectedStash() ? versionActions : undefined}
          run={(file, id) => w.inspectVersion(file, id)}
          context={changes() ? context : undefined}
          resetKey={
            commit() && w.selectedStash()
              ? "stash:" + w.selectedStash()!.oid
              : commit()
                ? w
                    .picked()
                    .map((c) => c.sha)
                    .join(",") +
                  String(w.comparing()) +
                  String(w.tree())
                : changes()
                  ? "work"
                  : "hidden"
          }
          mixed={changes() ? mixed() : undefined}
          checked={changes() && !w.lists().staging ? w.checked() : undefined}
          check={changes() && !w.lists().staging ? check : undefined}
          groups={groups()}
          root={w.repo.root}
          error={(Menu) => w.errors.update((old) => ({ ...old, Menu }))}
          current={w.active()}
          select={(f) => w.showFile(f)}
          loading={changes() && w.busy().includes("Changes")}
          clean={
            changes() && !w.files().length && !w.busy().includes("Changes") && !w.errors().Changes
          }
          empty={
            changes()
              ? w.busy().includes("Changes")
                ? t("Loading…")
                : w.errors().Changes || t("Working tree clean")
              : w.busy().includes("Details")
                ? t("Loading…")
                : w.errors().Details || t("Empty commit")
          }
        />
      </View>
      <If when={changes()}>
        <Each of={[w.lists().active]}>{(id) => <Draft w={w} group={id()} />}</Each>
      </If>
    </View>
  );
}
