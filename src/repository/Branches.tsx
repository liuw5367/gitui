import { useCopy } from "../ui/Copy";
import { LinkedGroups } from "./Linked";
import { MenuTrigger } from "../ui/MenuTrigger";
import { remoteDetails, type Remote } from "../git/remotes";
import { stashRowKey } from "../git/stash";
import { trackingCounts } from "../git/refs";
import { stashMenu } from "./StashManager";
import { Favorite } from "./BranchPicker";
import { t } from "../settings/i18n";
import { refRows } from "./refTree";
import { context } from "./BranchMenu";
import { cleanup, computed, effect, signal, Scroll, View } from "nsh";
import { Menu } from "nsh/desktop";
import { Input } from "nsh/base";
import { colors, focusRing, rowHover, rowSelection, type } from "../design/theme";
import { Button, FilterField, Hint, Label, ListStatus, searchStyle } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Branches(p: { openLinked: (path: string) => void; w: Workbench; gutter: number }) {
  const query = signal("");
  const focused = signal(false);
  const merged = signal(false);
  const candidates = signal<string[]>([]);
  const key = "Merged branches";
  effect(() => {
    const w = p.w;
    if (!merged()) return;
    const head = w.headSha(),
      refs = w.refs(),
      favorites = w.favorites();
    candidates.set([]);
    if (!head || !w.current()) return;
    void w.read(
      key,
      async (git) => {
        const raw = await git.run([
          "for-each-ref",
          "--merged=" + head,
          "--format=%(objectname) %(refname)",
          "refs/heads",
        ]);
        const tips = new Set(raw.split("\n"));
        return refs
          .filter(
            (r) =>
              r.kind === "Local" &&
              !r.current &&
              !r.worktree &&
              !favorites.includes(r.full) &&
              !["main", "master", "develop", "trunk"].includes(r.name) &&
              !r.tracking.includes("ahead ") &&
              tips.has(r.sha + " " + r.full),
          )
          .map((r) => r.full);
      },
      candidates.set,
    );
    return () => w.cancel(key);
  });
  const cleanupRows = () =>
    p.w
      .refs()
      .filter(
        (r) =>
          candidates().includes(r.full) &&
          r.name.toLowerCase().includes(query().trim().toLowerCase()),
      );
  const closed = p.w.closedGroups;
  const expanded = p.w.expandedFolders;
  effect(() => {
    if (!p.w.revealStashes()) return;
    p.w.revealStashes.set(0);
    query.set("");
    closed.set(new Set(["Favorites", "Recent branches", "Local", "Remotes", "Tags"]));
  });
  const remoteRows = signal<Remote[]>([]);
  effect(() => {
    void p.w.remotes();
    void p.w.read("Remote URLs", remoteDetails, remoteRows.set);
  });
  cleanup(() => p.w.cancel("Remote URLs"));
  const searching = () => !!query().trim();
  function toggle(id: string) {
    if (searching()) return;
    const next = new Set(closed());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    closed.set(next);
  }
  function toggleFolder(id: string) {
    if (searching()) return;
    const next = new Set(expanded());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded.set(next);
  }
  const groups = computed(() => {
    const term = query().trim().toLowerCase();
    const matches = p.w.refs().filter((r) => r.name.toLowerCase().includes(term));
    const byId = new Map(matches.map((r) => [r.full, r]));
    const ordered = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? []);
    return new Map([
      ["Favorites", ordered(p.w.favorites())],
      ["Recent branches", ordered(p.w.recentBranches())],
      ...["Local", "Tags"].map((kind) => [kind, matches.filter((r) => r.kind === kind)] as const),
    ]);
  });
  const remotes = computed(() => {
    const term = query().trim().toLowerCase();
    const byName = new Map(
      remoteRows().map((remote) => [
        remote.name,
        { remote, refs: [] as ReturnType<Workbench["refs"]> },
      ]),
    );
    for (const ref of p.w.refs()) {
      if (ref.kind !== "Remotes" || !ref.name.toLowerCase().includes(term)) continue;
      let split = ref.name.lastIndexOf("/");
      while (split >= 0) {
        const match = byName.get(ref.name.slice(0, split));
        if (match) {
          match.refs.push(ref);
          break;
        }
        split = ref.name.lastIndexOf("/", split - 1);
        if (split === 0) break;
      }
    }
    return [...byName.values()].filter(
      ({ remote, refs }) => refs.length || remote.name.toLowerCase().includes(term),
    );
  });
  const stashes = () =>
    p.w.stashes().filter((row) => row.title.toLowerCase().includes(query().trim().toLowerCase()));
  const refs = (group: string) => groups().get(group) ?? [];
  const remoteSection = () => (
    <If when={remotes().length || !searching()}>
      <View
        role="button"
        class="flex-row items-center gap-1 py-2"
        onPress={() => toggle("Remotes")}
      >
        <Icon
          name={closed().has("Remotes") && !searching() ? "ChevronRight" : "ChevronDown"}
          color={colors().muted}
          size={13}
        />
        <Label text={t("Remotes") + " · " + remotes().length} tone="muted" size="meta" bold />
      </View>
      <If when={searching() || !closed().has("Remotes")}>
        <If when={!searching() && p.w.errors()["Remote URLs"]}>
          <Label text={t("Could not read remote addresses")} tone="negative" size="meta" />
        </If>
        <Each of={remotes()}>
          {(item) => {
            const remote = () => item().remote;
            const key = () => "Remotes/" + remote().name;
            return (
              <>
                <View class="flex-row items-center gap-1 px-1">
                  <View
                    role="button"
                    focusable
                    accessibilityLabel={"Remote " + remote().name}
                    onPress={() => toggleFolder(key())}
                    class="flex-1 flex-row items-center gap-1 h-6 rounded-md hover:bg-foreground/5 dark:hover:bg-foreground/10"
                  >
                    <Icon
                      name={searching() || expanded().has(key()) ? "ChevronDown" : "ChevronRight"}
                      color={colors().muted}
                      size={12}
                    />
                    <Icon name="Cloud" size={14} color={colors().accent} />
                    <Label text={remote().name} bold grow />
                  </View>
                  <MenuTrigger
                    icon="Ellipsis"
                    tone="muted"
                    small
                    accessibilityLabel={"Remote actions " + remote().name}
                    hint="Remote actions"
                    disabled={!!p.w.writing()}
                    items={[
                      { id: "edit", label: t("Edit remote URL") },
                      { id: "remove", label: t("Remove remote") },
                    ]}
                    onSelect={(e) =>
                      p.w.remoteDialog.set({ remote: remote(), remove: e.id === "remove" })
                    }
                  />
                </View>
                <If when={searching() || expanded().has(key())}>
                  <View class="pl-2">
                    <RefTree
                      w={p.w}
                      focused={focused()}
                      rows={refRows(
                        item().refs,
                        expanded(),
                        key() + ":",
                        searching(),
                        remote().name.length + 1,
                      )}
                      expanded={expanded()}
                      searching={searching()}
                      toggle={toggleFolder}
                    />
                  </View>
                </If>
              </>
            );
          }}
        </Each>
      </If>
    </If>
  );
  return (
    <View class="flex-1 gap-2">
      <View class="flex-row gap-1">
        <FilterField>
          <Input
            class="flex-1"
            style={searchStyle()}
            accessibilityLabel="Search branches and tags"
            tooltip={<Hint label="Search branches, tags and paths" />}
            placeholder={t(type.body >= 15 ? "Search branches" : "Search branches, tags and paths")}
            value={query()}
            onChange={(e) => query.set(e.value)}
          />
        </FilterField>
        <Button
          compact
          icon="GitMerge"
          label="Merged branches"
          selected={merged()}
          disabled={!merged() && !p.w.current()}
          action={() => merged.set(!merged())}
        />
      </View>
      <Scroll
        class="flex-1"
        style={{ marginRight: -p.gutter }}
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => focused.set(false)}
      >
        <View style={{ paddingRight: p.gutter }}>
          <If
            when={merged()}
            else={
              <>
                <Each of={["Favorites", "Recent branches", "Local", "Remotes", "Tags"]}>
                  {(group) => (
                    <If when={group() !== "Remotes"} else={remoteSection()}>
                      <If when={refs(group()).length || (!query() && group() === "Tags")}>
                        <View
                          role="button"
                          class="flex-row items-center gap-1 py-2"
                          onPress={() => toggle(group())}
                        >
                          <Icon
                            name={
                              !searching() && closed().has(group()) ? "ChevronRight" : "ChevronDown"
                            }
                            color={colors().muted}
                            size={13}
                          />
                          <Label
                            text={t(group()) + " · " + refs(group()).length}
                            tone="muted"
                            size="meta"
                            bold
                          />
                        </View>
                        <If when={searching() || !closed().has(group())}>
                          <RefTree
                            w={p.w}
                            focused={focused()}
                            rows={refRows(refs(group()), expanded(), group(), searching())}
                            expanded={expanded()}
                            searching={searching()}
                            toggle={toggleFolder}
                          />
                        </If>
                      </If>
                    </If>
                  )}
                </Each>
                <If when={stashes().length || !searching()}>
                  <View
                    role="button"
                    class="flex-row items-center gap-1 py-2"
                    onPress={() => toggle("Stashes")}
                    onContextMenu={(e) => {
                      void Menu.popup(
                        [
                          {
                            label: t("Save stash"),
                            disabled: !!p.w.pending() || !!p.w.writing() || !p.w.files().length,
                            onSelect: () => p.w.stashAction.set({ action: "Save" }),
                          },
                        ],
                        e.pagePosition,
                      ).catch((err) => p.w.errors.update((old) => ({ ...old, Menu: String(err) })));
                    }}
                  >
                    <Icon
                      name={
                        closed().has("Stashes") && !searching() ? "ChevronRight" : "ChevronDown"
                      }
                      color={colors().muted}
                      size={13}
                    />
                    <Label
                      text={t("Stashes") + " · " + stashes().length}
                      tone="muted"
                      size="meta"
                      bold
                    />
                  </View>
                  <If when={searching() || !closed().has("Stashes")}>
                    <Each of={stashes()}>
                      {(stash) => (
                        <View
                          role="button"
                          accessibilityLabel={"Locate stash " + stash().index}
                          focusable
                          onPress={() => p.w.locateStash(stash())}
                          onContextMenu={(e) => stashMenu(p.w, stash(), e)}
                          class="flex-row gap-1 items-center px-1 rounded-md"
                          focusVisibleStyle={{ ...focusRing(), outlineOffset: -2 }}
                          hoverStyle={rowHover(
                            p.w.target()?.sha === stashRowKey(stash()),
                            focused(),
                          )}
                          style={{
                            height: 24,
                            backgroundColor:
                              p.w.target()?.sha === stashRowKey(stash())
                                ? rowSelection(true, focused())
                                : undefined,
                          }}
                        >
                          <View style={{ width: 12 }} />
                          <Icon name="Archive" size={14} color={colors().accent} />
                          <Label
                            text={"stash@{" + stash().index + "} · " + stash().title}
                            size="meta"
                            grow
                          />
                        </View>
                      )}
                    </Each>
                  </If>
                </If>
                <LinkedGroups
                  w={p.w}
                  query={query()}
                  focused={focused()}
                  otherMatches={
                    [...groups().values()].some((rows) => rows.length > 0) ||
                    remotes().length > 0 ||
                    stashes().length > 0
                  }
                  open={p.openLinked}
                  toggle={toggle}
                />
              </>
            }
          >
            <View class="gap-2">
              <Label bold text={t("Merged branches") + " · " + p.w.head()} />
              <Label
                size="meta"
                wrap
                tone="muted"
                text={t(
                  "Review local branches before deleting. Favorites and checked out branches are hidden.",
                )}
              />
              <If when={!cleanupRows().length}>
                <ListStatus
                  loading={p.w.busy().includes(key)}
                  error={p.w.errors()[key]}
                  empty="No matching branches"
                />
              </If>
              <Each of={cleanupRows()}>
                {(r) => (
                  <View
                    class="flex-row items-center gap-1"
                    tooltip={<Hint literal label={r().name} />}
                  >
                    <Label grow text={r().name} />
                    <Label size="small" mono text={r().sha.slice(0, 8)} />
                    <Button
                      compact
                      icon="Trash2"
                      label={"Review deletion " + r().name}
                      disabled={!!p.w.pending() || !!p.w.writing()}
                      action={() => p.w.request("Delete", r(), undefined, true)}
                    />
                  </View>
                )}
              </Each>
            </View>
          </If>
        </View>
      </Scroll>
    </View>
  );
}

function RefTree(p: {
  w: Workbench;
  focused: boolean;
  rows: ReturnType<typeof refRows>;
  expanded: ReadonlySet<string>;
  searching: boolean;
  toggle: (id: string) => void;
}) {
  const copy = useCopy();
  return (
    <Each of={p.rows}>
      {(row) => (
        <View style={{ paddingLeft: Math.min(row().depth, 6) * 8 }}>
          <If when={row().path}>
            {(path) => (
              <View
                role="button"
                focusable
                accessibilityLabel={path()}
                tooltip={<Hint literal label={path()} />}
                onPress={() => p.toggle(path())}
                class="flex-row items-center gap-1 px-1 h-6 rounded-md hover:bg-foreground/5 dark:hover:bg-foreground/10"
              >
                <Icon
                  name={!p.searching && !p.expanded.has(path()) ? "ChevronRight" : "ChevronDown"}
                  color={colors().muted}
                  size={12}
                />
                <Icon name="Folder" color={colors().muted} size={14} />
                <Label text={row().name} grow />
              </View>
            )}
          </If>
          <If when={row().ref}>
            {(r) => {
              const upstream = () => r().kind === "Local" && r().upstream;
              const ahead = () => trackingCounts(r().tracking).ahead;
              const behind = () => trackingCounts(r().tracking).behind;
              return (
                <View
                  onContextMenu={(e) => context(p.w, r(), e, copy)}
                  class="flex-row items-center px-1 rounded-md"
                  hoverStyle={rowHover(p.w.target()?.full === r().full, p.focused)}
                  style={{
                    backgroundColor: rowSelection(p.w.target()?.full === r().full, p.focused),
                  }}
                >
                  <View
                    class="flex-row items-center flex-1 gap-1"
                    style={{ height: 24, paddingLeft: 16 }}
                    role="button"
                    focusable
                    focusVisibleStyle={{ ...focusRing(), outlineOffset: -2 }}
                    accessibilityLabel={"Locate " + r().full}
                    tooltip={<Hint literal label={r().name} />}
                    onPress={() => p.w.locate(r())}
                  >
                    <Icon
                      name={
                        r().kind === "Remotes"
                          ? "GitBranch"
                          : r().current
                            ? "Check"
                            : r().kind === "Tags"
                              ? "Tag"
                              : "GitBranch"
                      }
                      color={colors().accent}
                      size={14}
                    />
                    <Label text={row().name} bold={r().current} grow />
                  </View>
                  <If when={r().kind === "Local" && (ahead() || behind())}>
                    <View
                      class="flex-row items-center gap-1"
                      tooltip={<Hint label={r().tracking} />}
                    >
                      <If when={ahead()}>
                        <Label text={ahead() + "↑"} tone="muted" size="small" />
                      </If>
                      <If when={behind()}>
                        <Label text={behind() + "↓"} tone="muted" size="small" />
                      </If>
                    </View>
                  </If>
                  <If when={upstream()}>
                    <View
                      accessibilityLabel={"Upstream " + r().upstream}
                      class="items-center justify-center"
                      style={{ width: 24, height: 24 }}
                      tooltip={
                        <Hint
                          literal
                          label={r().upstream + (r().tracking === "gone" ? " · " + t("Gone") : "")}
                        />
                      }
                    >
                      <Icon name="Cloud" color={colors().muted} size={14} />
                    </View>
                  </If>
                  <If when={r().kind !== "Tags"}>
                    <Favorite w={p.w} full={r().full} dense />
                  </If>
                </View>
              );
            }}
          </If>
        </View>
      )}
    </Each>
  );
}
