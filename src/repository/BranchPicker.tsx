import { Heading, surface, shade, footer, dialogField } from "../ui/Dialog";
import { Check } from "../ui/Check";
import { t } from "../settings/i18n";
import { cleanup, computed, List, signal, Text, View } from "nsh";
import { options, context } from "./BranchMenu";
import { Input, MenuButton } from "nsh/base";
import { colors, glyph, layout } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { shortSha, commits, format, type Commit } from "../git/parse";
import { CommitPreview } from "./CommitPreview";
import { branchAction, resetModes, type Action, type Request } from "../git/branches";
import { deleteUpstream, pushTag, refDestinations, syncRef } from "../git/sync";
import type { Workbench } from "./workbench";

const branchActionClass =
  "items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 active:opacity-60";
const branchActionStyle = () => ({
  width: layout.button,
  height: layout.button,
  borderRadius: layout.radius,
});

export function Favorite(p: { w: Workbench; full: string; dense?: boolean }) {
  const active = () => p.w.favorites().includes(p.full);
  const label = () => (active() ? "Remove favorite" : "Add favorite");
  return (
    <View
      role="button"
      accessibilityLabel={label() + " " + p.full}
      tooltip={<Hint label={label()} />}
      class={branchActionClass}
      style={p.dense ? { ...branchActionStyle(), width: 24, height: 24 } : branchActionStyle()}
      onPress={() => void p.w.favorite(p.full)}
    >
      <Icon
        name={active() ? "StarFilled" : "Star"}
        size={glyph.small}
        color={active() ? colors().modified : colors().ink}
      />
    </View>
  );
}

export function BranchPicker(p: { w: Workbench }) {
  const w = p.w;
  const query = signal("");
  const matches = computed(() => {
    const term = query().trim().toLowerCase();
    const rank = new Map<string, number>();
    for (const id of [...w.favorites(), ...w.recentBranches()])
      if (!rank.has(id)) rank.set(id, rank.size);
    const priority = (full: string) => rank.get(full) ?? rank.size;
    return w
      .refs()
      .filter((r) => r.kind !== "Tags" && r.name.toLowerCase().includes(term))
      .sort(
        (a, b) =>
          priority(a.full) - priority(b.full) ||
          Number(a.kind === "Remotes") - Number(b.kind === "Remotes"),
      );
  });
  return (
    <View class="flex-1 gap-2">
      <View class="flex-row items-center">
        <Label text={t("Switch branch")} bold size="title" grow />
        <Button
          label="New branch"
          icon="Plus"
          disabled={!w.headSha()}
          action={() =>
            w.request("Create", {
              kind: "Commit",
              name: w.head(),
              sha: w.headSha(),
              current: false,
            })
          }
        />
      </View>
      <Input
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Escape") w.dialog.set(null);
        }}
        accessibilityLabel="Find branch"
        placeholder={t("Find branch")}
        value={query()}
        onChange={(e) => query.set(e.value)}
        style={dialogField()}
      />
      <If when={!matches().length}>
        <Label tone="muted" text={t("No results")} />
      </If>
      <List
        class="flex-1"
        style={{ marginRight: -16 }}
        estimatedItemSize={layout.field + 2}
        separator={<View style={{ height: 2 }} />}
        keyExtractor={(r) => r.full}
        each={matches()}
      >
        {(r) => (
          <View
            class="flex-row items-center"
            style={{ paddingRight: 16 }}
            onContextMenu={(e) => context(w, r(), e)}
          >
            <View
              role="button"
              accessibilityLabel={"Switch to " + r().name}
              class="flex-1 flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
              style={{
                height: layout.field,
                backgroundColor: r().current ? colors().selected : undefined,
              }}
              onPress={() => {
                if (r().current) return w.dialog.set(null);
                w.request(r().kind === "Local" ? "Switch" : "Track", r());
              }}
            >
              <Icon
                name={r().current ? "Check" : r().kind === "Remotes" ? "Cloud" : "GitBranch"}
                size={14}
                color={colors().accent}
              />
              <Label text={r().name} grow bold={r().current} />
            </View>
            <Button
              compact
              label="Locate in history"
              icon="Locate"
              action={() => {
                w.dialog.set(null);
                w.locate(r());
              }}
            />
            <Favorite w={w} full={r().full} />
            <MenuButton
              tooltip={<Hint label="Branch actions" />}
              accessibilityLabel={"Actions " + r().name}
              items={options(r(), w.remotes()).map((items, i) => ({
                id: "group-" + i,
                label: "",
                inline: true,
                items,
              }))}
              style={branchActionStyle()}
              class={branchActionClass}
              onSelect={(e) => w.request(e.id as Action, r())}
            >
              <Icon name="Ellipsis" size={glyph.small} color={colors().ink} />
            </MenuButton>
          </View>
        )}
      </List>
    </View>
  );
}

function Confirm(p: { w: Workbench; request: Request }) {
  const w = p.w;
  const req = p.request;
  const parent = signal(0);
  const reset = resetModes.find((mode) => mode.action === req.action);
  const applyCommit = req.action === "Cherry-pick" || req.action === "Revert";
  const merge = req.commits?.find((c) => c.parents.length > 1);
  const preview = signal<Commit[]>([]);
  if (!applyCommit) {
    void w.read(
      "Commit preview",
      async (git) => {
        const integrate = (req.action === "Merge" || req.action === "Rebase") && req.sha;
        const range =
          req.action === "Merge"
            ? req.sha + ".." + req.target.sha
            : req.target.sha + ".." + req.sha;
        const list = (revision: string, one: boolean) =>
          git
            .run([
              "log",
              "--no-show-signature",
              "--topo-order",
              "-z",
              "--format=" + format,
              ...(one ? ["-1"] : []),
              revision,
              "--",
            ])
            .then(commits);
        const target = await list(req.target.sha, true);
        if (!integrate) return target;
        return [...target, ...(await list(range, false)).filter((c) => c.sha !== req.target.sha)];
      },
      (rows) => preview.set(rows),
    );
    cleanup(() => w.cancel("Commit preview"));
  }
  const stash = signal(w.autoStash());
  const input = ["Track", "Create", "Rename", "Tag"].includes(req.action);
  const name = signal(req.action === "Track" ? req.target.name.split("/").slice(1).join("/") : "");
  const switchAfterCreate = signal(false);
  const message = signal("");
  const confirmDelete = signal(false),
    removeRemote = signal(false);
  const local = req.action === "Delete" && req.target.kind === "Local" ? req.target : null;
  const upstream =
    local?.remote && local.destination?.startsWith("refs/heads/")
      ? w.refs().find((r) => r.kind === "Remotes" && r.full === local.trackingRef)
      : undefined;
  const network = req.action === "Push ref" || req.action === "Delete remote branch";
  const choices = () =>
    network && req.target.kind !== "Commit" ? refDestinations(req.target, w.remotes()) : [];
  const selectedRemote = signal(choices()[0]?.remote ?? "");
  const destination = () => choices().find((d) => d.remote === selectedRemote());
  const disabled = () =>
    (!!local && !confirmDelete()) ||
    (network && !destination()) ||
    !!w.writing() ||
    w.busy().includes("Changes") ||
    (input && !name().trim()) ||
    (req.action === "Reset hard" && !confirmDelete()) ||
    (applyCommit && !!merge && (req.commits?.length !== 1 || !parent()));
  function execute(remote?: string) {
    if (disabled() || (remote && !w.remotes().includes(remote))) return;
    const tag = name().trim();
    const to = destination();
    const confirmed = confirmDelete(),
      remoteBranch = confirmed && removeRemote() ? upstream : undefined;
    w.dialog.set(null);
    void w.write(
      remote ? "Create & Push" : req.action,
      async (git) => {
        if (network && to) {
          w.pushing.set(git);
          try {
            await syncRef(git, req, to);
          } catch (err) {
            if (String(err).includes("Cancelled"))
              throw Error("Operation stopped. Verify remote status.");
            throw err;
          }
          if (req.action === "Push ref") w.focusAfterWrite(req.target.sha);
          return;
        }
        if (remoteBranch)
          await deleteUpstream(git, { ...req, confirmDelete: confirmed }, remoteBranch);
        try {
          await branchAction(
            git,
            {
              ...req,
              confirmDelete: confirmed,
              mainline: parent(),
              switchAfterCreate: switchAfterCreate(),
              tagMessage: message().trim(),
            },
            tag,
            stash(),
          );
        } catch (err) {
          if (remoteBranch)
            throw Error("Remote branch deleted. Local deletion failed: " + String(err));
          throw err;
        }
        if (remote) {
          w.pushing.set(git);
          try {
            await pushTag(git, tag, remote);
          } catch (err) {
            throw Error(
              "Tag created locally. Push did not complete; verify remote status. " + String(err),
            );
          }
        }
        if (reset || ["Merge", "Rebase", "Cherry-pick", "Revert"].includes(req.action))
          w.focusAfterWrite();
        else if (remote) w.focusAfterWrite(req.target.sha);
        else if (
          !["Tag", "Delete tag"].includes(req.action) &&
          (req.action !== "Create" || switchAfterCreate())
        )
          w.resetNavigation();
      },
      network || req.action === "Delete tag",
    );
  }
  return (
    <View class="gap-3">
      <Heading
        icon="GitBranch"
        text={
          t(req.action === "Push ref" ? "Push" : req.action) +
          " · " +
          (network || req.action === "Delete tag" ? req.target.name : req.head)
        }
      />
      <If when={applyCommit}>
        <Label
          text={
            req.action === "Revert"
              ? t("Create a new commit that reverses the selected commit.")
              : "Apply " + req.commits?.length + " commits in this order"
          }
          tone="muted"
        />
        <If when={merge}>
          {(m) => (
            <If
              when={req.commits?.length === 1}
              else={<Label text={t("Select merge commits separately.")} tone="negative" />}
            >
              <MenuButton
                accessibilityLabel="Choose mainline"
                items={m().parents.map((id, i) => ({
                  id: String(i + 1),
                  label: "Parent " + (i + 1) + " · " + shortSha(id),
                  checked: parent() === i + 1,
                }))}
                onSelect={(e) => parent.set(Number(e.id))}
              >
                <Label
                  text={
                    parent()
                      ? "Mainline · " + shortSha(m().parents[parent() - 1])
                      : "Choose mainline parent…"
                  }
                  tone="accent"
                />
              </MenuButton>
            </If>
          )}
        </If>
        <CommitPreview rows={req.commits ?? []} />
      </If>
      <If when={!applyCommit}>
        <If
          when={preview().length}
          else={
            <View class="gap-1">
              <Label
                text={shortSha(req.target.sha) + " · " + req.target.name}
                tone="muted"
                size="meta"
              />
              <Label
                text={w.errors()["Commit preview"] || t("Loading…")}
                tone="muted"
                size="meta"
              />
            </View>
          }
        >
          <CommitPreview
            rows={preview()}
            target={
              req.target.kind === "Commit"
                ? undefined
                : { sha: req.target.sha, name: req.target.name }
            }
          />
        </If>
      </If>
      <If when={reset}>
        {(mode) => (
          <Text style={{ color: req.action === "Reset hard" ? colors().negative : colors().muted }}>
            {t(mode().description)}
          </Text>
        )}
      </If>
      <If when={req.action === "Reset hard"}>
        <View class="flex-row">
          <Check
            label="Confirm hard reset"
            checked={!!confirmDelete()}
            action={() => confirmDelete.set(!confirmDelete())}
          />
        </View>
      </If>
      <If when={req.action === "Merge" || req.action === "Rebase"}>
        <Label
          text={
            req.action === "Merge"
              ? "Merge selected revision into " + req.head
              : "Replay " + req.head + " onto selected revision"
          }
          tone="modified"
        />
      </If>
      <If when={req.action === "Detach"}>
        <Label
          text={t("Detached HEAD · create a branch to keep new commits.")}
          tone="modified"
          size="meta"
        />
      </If>
      <If when={local}>
        <Label text={t("Unmerged commits can be lost.")} tone="negative" />
        <View class="flex-row">
          <Check
            label="Confirm deletion"
            checked={!!confirmDelete()}
            action={() => confirmDelete.set(!confirmDelete())}
          />
        </View>
        <View class="flex-row">
          <Check
            label="Delete remote"
            checked={!!removeRemote()}
            disabled={!upstream}
            action={() => removeRemote.set(!removeRemote())}
          />
        </View>
        <If when={local?.remote && local.destination}>
          <Text style={{ color: colors().muted }}>
            {local!.remote + " · " + local!.destination}
          </Text>
        </If>
      </If>
      <If when={network}>
        <If when={choices().length > 1}>
          <MenuButton
            accessibilityLabel="Choose remote"
            items={choices().map((d) => ({
              id: d.remote,
              label: d.remote,
              checked: d.remote === selectedRemote(),
            }))}
            onSelect={(e) => selectedRemote.set(e.id)}
          >
            <Label text={t("Remote") + " · " + selectedRemote() + " ▾"} tone="accent" />
          </MenuButton>
        </If>
        <Label
          text={
            destination()
              ? destination()!.remote + " · " + destination()!.ref
              : t("No remote destination")
          }
          mono
          tone={req.action === "Delete remote branch" ? "negative" : "accent"}
        />
        <If when={req.action === "Delete remote branch"}>
          <Label
            text={t("Delete this branch on the remote? Local branches stay unchanged.")}
            tone="negative"
          />
        </If>
      </If>
      <If when={req.action === "Delete tag"}>
        <Label text={t("Delete this local tag? Remote tags stay unchanged.")} tone="negative" />
      </If>
      <If when={input}>
        <Input
          autoFocus
          accessibilityLabel={req.action === "Tag" ? "Tag name" : "Branch name"}
          placeholder={t(req.action === "Tag" ? "Tag name" : "New branch name")}
          value={name()}
          onChange={(e) => name.set(e.value)}
          onSubmit={req.action === "Create" ? () => execute() : undefined}
          style={dialogField()}
        />
      </If>
      <If when={req.action === "Tag"}>
        <Input
          accessibilityLabel="Tag message"
          placeholder={t("Tag message (optional)")}
          value={message()}
          onChange={(e) => message.set(e.value)}
          style={dialogField()}
        />
      </If>
      <If
        when={
          !network &&
          !reset &&
          !["Rename", "Delete", "Delete tag", "Tag", "Revert"].includes(req.action)
        }
      >
        <View class="flex-row">
          <Check label="Auto stash" checked={!!stash()} action={() => stash.set(!stash())} />
        </View>
      </If>
      <If when={req.action === "Create"}>
        <View class="flex-row">
          <Check
            label="Switch to new branch"
            checked={!!switchAfterCreate()}
            action={() => switchAfterCreate.set(!switchAfterCreate())}
          />
        </View>
      </If>
      <View class="flex-row justify-end items-center gap-2" style={footer()}>
        <Button dialog label="Cancel" action={() => w.dialog.set(null)} />
        <If when={req.action === "Tag" && w.remotes().length === 1}>
          <Button
            dialog
            label="Create & Push"
            disabled={disabled()}
            action={() => execute(w.remotes()[0])}
          />
        </If>
        <If when={req.action === "Tag" && w.remotes().length > 1}>
          <MenuButton
            accessibilityLabel="Create & Push"
            disabled={disabled()}
            items={w.remotes().map((remote) => ({ id: remote, label: remote }))}
            onSelect={(e) => execute(e.id)}
            class="flex-row items-center gap-1 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            style={{ height: layout.button, opacity: disabled() ? 0.48 : 1 }}
          >
            <Label text={t("Create & Push")} />
            <Icon name="ChevronDown" size={11} color={colors().muted} />
          </MenuButton>
        </If>
        <Button
          dialog
          primary
          label={req.action === "Push ref" ? "Push" : req.action}
          disabled={disabled()}
          action={() => execute()}
        />
      </View>
    </View>
  );
}

export function BranchDialog(p: { w: Workbench; left: number }) {
  const w = p.w;
  const pickerHeight = () => {
    const rows = Math.max(2, w.refs().filter((r) => r.kind !== "Tags").length);
    return Math.min(360, 50 + layout.button + layout.field + (layout.field + 2) * rows);
  };
  return (
    <If when={w.dialog()}>
      {(value) => (
        <>
          <View
            class="absolute inset-0"
            style={{ backgroundColor: value() === "picker" ? undefined : shade().backgroundColor }}
            onPress={() => w.dialog.set(null)}
          />
          <View
            class="absolute self-center shadow-lg"
            style={{
              ...(value() === "picker"
                ? { ...surface("popover"), top: layout.toolbar, padding: 12 }
                : surface()),
              left: value() === "picker" ? p.left : undefined,
              width: value() === "picker" ? 324 : 460,
              maxHeight: "84%",
              height: value() === "picker" ? pickerHeight() : undefined,
            }}
          >
            <If when={value() === "picker"}>
              <BranchPicker w={w} />
            </If>
            <Each of={typeof value() === "object" ? [value() as Request] : []}>
              {(req) => <Confirm w={w} request={req()} />}
            </Each>
          </View>
        </>
      )}
    </If>
  );
}
