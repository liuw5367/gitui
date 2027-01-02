import { PaletteField, paletteField } from "./SearchModes";
import { shortPath } from "../ui/shortPath";
import { useCopy } from "../ui/Copy";
import { listNavigation, pickerEscape } from "../ui/listNavigation";
import { trackingCounts, type Ref } from "../git/refs";
import { MenuTrigger } from "../ui/MenuTrigger";
import { ModalBody, ModalHeading, Modal, surface, ModalFooter } from "../ui/Dialog";
import { Check } from "../ui/Check";
import { t } from "../settings/i18n";
import { cleanup, computed, List, signal, Text, View } from "nsh";
import { options, context } from "./BranchMenu";
import { Input as SearchInput } from "nsh/base";
import { Alert, AlertDescription, Input } from "nsh-ui";
import { colors, glyph, layout } from "../design/theme";
import { Button, Hint, ListStatus, Label, iconButtonClass, iconButtonStyle } from "../ui/Controls";
import { SelectControl } from "../ui/Select";
import { Icon } from "../ui/Icon";
import { shortSha, commits, format, type Commit } from "../git/parse";
import { CommitPreview } from "./CommitPreview";
import { resetModes, type Action, type Request } from "../git/branches";
import { refDestinations } from "../git/sync";
import { runBranch } from "./branchRun";
import type { Workbench } from "./workbench";

export function Favorite(p: { w: Workbench; full: string; dense?: boolean }) {
  const active = () => p.w.favorites().includes(p.full);
  const label = () => (active() ? "Remove favorite" : "Add favorite");
  return (
    <View
      role="button"
      accessibilityLabel={label() + " " + p.full}
      tooltip={<Hint label={label()} />}
      class={iconButtonClass}
      style={p.dense ? { ...iconButtonStyle(), width: 24, height: 24 } : iconButtonStyle()}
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

function cancelDialog(w: Workbench) {
  w.dialog.set(null);
  w.restoreFocus();
}
function trackingSummary(value: string) {
  const { ahead, behind } = trackingCounts(value);
  return [ahead && "↑" + ahead, behind && "↓" + behind].filter(Boolean).join(" ") || value;
}
export function BranchPicker(p: {
  w: Workbench;
  compareTo?: Pick<Ref, "sha" | "name"> & { full?: string };
}) {
  const copy = useCopy();
  const w = p.w;
  const query = signal("");
  const matches = computed(() => {
    const term = query().trim().toLowerCase();
    const rank = new Map<string, number>();
    for (const id of [...w.recentBranches(), ...w.favorites()])
      if (!rank.has(id)) rank.set(id, rank.size);
    const priority = (full: string) => rank.get(full) ?? rank.size;
    const exact = (r: Ref) =>
      !term
        ? 0
        : r.name.toLowerCase() === term
          ? 2
          : r.kind === "Remotes" && r.name.split("/").slice(1).join("/").toLowerCase() === term
            ? 1
            : 0;
    return w
      .refs()
      .filter(
        (r) =>
          (!!p.compareTo || r.kind !== "Tags") &&
          r.full !== p.compareTo?.full &&
          r.name.toLowerCase().includes(term),
      )
      .sort(
        (a, b) =>
          exact(b) - exact(a) ||
          priority(a.full) - priority(b.full) ||
          Number(a.kind === "Remotes") - Number(b.kind === "Remotes"),
      );
  });

  const composing = pickerEscape(() => cancelDialog(w));
  const nav = listNavigation(
    matches,
    (r) => r.full,
    () => (query() ? undefined : w.refs().find((r) => r.current)?.full),
    composing,
  );
  const offer = () =>
    !p.compareTo &&
    !!query().trim() &&
    !matches().length &&
    !!w.headSha() &&
    !w.busy().includes("Branches") &&
    !w.errors().Branches &&
    !w.pending() &&
    !w.writing();
  function create() {
    if (offer())
      w.request(
        "Create",
        { kind: "Commit", name: w.head(), sha: w.headSha(), current: false },
        true,
        true,
        query().trim(),
      );
  }
  function activate(r: Ref) {
    if (w.writing()) return;
    const dest = p.compareTo;
    if (dest) {
      const from = { sha: r.sha, label: r.name };
      w.dialog.set(null);
      w.compareBranch({ from, to: { sha: dest.sha, label: dest.name } });
      return;
    }
    if (r.current) return cancelDialog(w);
    if (r.worktree && r.kind === "Local") {
      w.dialog.set(null);
      w.openLinked?.(r.worktree);
      return;
    }
    w.request(r.kind === "Local" ? "Switch" : "Track", r);
  }
  return (
    <View class="flex-1 gap-2">
      <If when={p.compareTo}>
        {(ref) => <Label bold text={t("Compare from Branch or Tag") + " → " + ref().name} />}
      </If>
      <View class="flex-row items-center gap-2">
        <PaletteField>
          <SearchInput
            autoFocus
            onCompositionChange={(e) => {
              composing.set(e.composing);
            }}
            onFocus={nav.onFocus}
            onBlur={nav.onBlur}
            accessibilityLabel="Find branch"
            placeholder={t("Find branch")}
            value={query()}
            onChange={(e) => {
              query.set(e.value);
              nav.reset();
            }}
            onSubmit={() => {
              const r = nav.active();
              if (!composing()) r ? activate(r) : create();
            }}
            style={paletteField()}
          />
        </PaletteField>
        <If when={!p.compareTo}>
          <If when={w.previousBranch()}>
            {(ref) => (
              <Button
                compact
                label="Switch to Previous Branch"
                icon="ArrowLeft"
                action={() => {
                  if (w.previousBranch()?.full === ref().full) w.switchPreviousBranch();
                }}
              />
            )}
          </If>
          <Button
            compact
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
        </If>
      </View>
      <If when={offer()}>
        <View
          role="button"
          accessibilityLabel="Create matching branch"
          onPress={create}
          class="px-2 py-1 rounded-md"
          style={{ backgroundColor: colors().selected }}
        >
          <Label bold text={"+ " + t("Create") + " " + shortPath(query().trim(), 30)} />
          <Label size="meta" tone="muted" text={t("From") + " " + shortPath(w.head(), 30)} />
        </View>
      </If>
      <If when={!matches().length && !offer()}>
        <ListStatus
          loading={w.busy().includes("Branches")}
          error={w.errors().Branches}
          filtered={!!query().trim()}
          empty={p.compareTo ? "No other references" : "No branches"}
        />
      </If>
      <List
        testID="branch-picker-results"
        class="flex-1"
        style={{ marginRight: -layout.pickerGutter }}
        estimatedItemSize={layout.field + 2}
        separator={<View style={{ height: 2 }} />}
        keyExtractor={(r) => r.full}
        each={matches()}
        ref={(node) => nav.bind(node)}
        onViewableItemsChange={({ viewableItems }) => nav.visible(viewableItems)}
      >
        {(r) => (
          <View
            class="flex-row items-center"
            style={{ paddingRight: layout.pickerGutter }}
            onContextMenu={(e) => {
              if (!p.compareTo) context(w, r(), e, copy);
            }}
          >
            <View
              role="button"
              accessibilityLabel={
                p.compareTo ? "Compare from " + r().full : "Switch to " + r().name
              }
              tooltip={
                <Hint
                  literal
                  label={[r().name, r().upstream, r().tracking, !r().current && r().worktree]
                    .filter(Boolean)
                    .join(" · ")}
                />
              }
              class="flex-1 flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
              style={{
                height: layout.field,
                backgroundColor: nav.active()?.full === r().full ? colors().selected : undefined,
              }}
              onPress={() => {
                activate(r());
              }}
            >
              <Icon
                name={r().current ? "Check" : r().kind === "Remotes" ? "Cloud" : "GitBranch"}
                size={14}
                color={colors().accent}
              />
              <Label text={shortPath(r().name, 23)} grow bold={r().current} />
              <If when={!p.compareTo && !r().current && r().worktree}>
                <Icon name="FolderGit2" color={colors().muted} size={14} />
              </If>
              <If when={!p.compareTo && r().tracking}>
                <Label size="meta" tone="muted" text={trackingSummary(r().tracking)} />
              </If>
            </View>
            <If when={!p.compareTo}>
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
              <MenuTrigger
                icon="Ellipsis"
                hint="Branch actions"
                accessibilityLabel={"Actions " + r().name}
                items={options(r(), w.remotes(), !!w.writing() || !!w.pending())
                  .filter((group) => group.length)
                  .map((items, i) => ({
                    id: "group-" + i,
                    label: "",
                    inline: true,
                    items,
                  }))}
                onSelect={(e) => w.request(e.id as Action, r())}
              />
            </If>
          </View>
        )}
      </List>
    </View>
  );
}

function Confirm(p: {
  w: Workbench;
  request: Request;
  composing: { (): boolean; set: (value: boolean) => void };
}) {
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
  const stash = signal(true);
  const input = ["Track", "Create", "Rename", "Tag"].includes(req.action);
  const composing = p.composing;
  const name = signal(
    req.action === "Rename"
      ? req.target.name
      : req.action === "Track"
        ? req.target.name.split("/").slice(1).join("/")
        : (req.initialName ?? ""),
  );
  const switchAfterCreate = signal(req.switchAfterCreate ?? true);
  const message = signal("");
  const confirmDelete = signal(false),
    removeRemote = signal(!!req.removeRemote);
  const local = req.action === "Delete" && req.target.kind === "Local" ? req.target : null;
  const upstream =
    local?.remote && local.destination?.startsWith("refs/heads/")
      ? w.refs().find((r) => r.kind === "Remotes" && r.full === local.trackingRef)
      : undefined;
  const network = req.action === "Push ref" || req.action === "Delete remote branch";
  const choices = () =>
    network && req.target.kind !== "Commit" ? refDestinations(req.target, w.remotes()) : [];
  const selectedRemote = signal(choices()[0]?.remote ?? "");
  const tagRemote = signal(w.remotes()[0] ?? "");
  const destination = () => choices().find((d) => d.remote === selectedRemote());
  const disabled = () =>
    (network && !destination()) ||
    (req.action === "Delete tag" && removeRemote() && !w.remotes().includes(tagRemote())) ||
    !!w.writing() ||
    w.busy().includes("Changes") ||
    (input && !name().trim()) ||
    (req.action === "Rename" && name().trim() === req.target.name) ||
    (req.action === "Reset hard" && !confirmDelete()) ||
    (applyCommit && !!merge && (req.commits?.length !== 1 || !parent()));
  function execute(remote?: string) {
    if (disabled() || (remote && !w.remotes().includes(remote))) return;
    const tag = name().trim();
    const to = destination();
    runBranch(w, req, {
      name: tag,
      mainline: parent(),
      switchAfterCreate: switchAfterCreate(),
      tagMessage: message(),
      confirmDelete: !!local || confirmDelete(),
      forceDelete: !!local && !!req.forceDelete,
      removeRemote: removeRemote(),
      upstream,
      autoStash: stash(),
      destination: to,
      pushRemote: remote,
      deleteTagRemote: req.action === "Delete tag" && removeRemote() ? tagRemote() : undefined,
    });
  }
  return (
    <View class="gap-3 shrink">
      <ModalHeading
        icon="GitBranch"
        text={
          t(req.action === "Push ref" ? "Push" : req.action) +
          " · " +
          (network || req.action === "Delete tag" || local ? req.target.name : req.head)
        }
      />
      <ModalBody>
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
                <SelectControl
                  label="Choose mainline"
                  value={parent() ? String(parent()) : ""}
                  placeholder="Choose mainline parent…"
                  items={m().parents.map((id, i) => ({
                    value: String(i + 1),
                    title: "Parent " + (i + 1) + " · " + shortSha(id),
                  }))}
                  change={(value) => parent.set(Number(value))}
                />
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
            <Text
              style={{ color: req.action === "Reset hard" ? colors().negative : colors().muted }}
            >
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
          <If when={req.forceDelete}>
            <Alert variant="destructive" icon="triangle-alert" role="none">
              <AlertDescription>
                {t(
                  "This branch contains commits not merged into HEAD or its upstream. Force deletion may leave them without a branch reference.",
                )}
              </AlertDescription>
            </Alert>
          </If>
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
            <SelectControl
              label="Choose remote"
              value={selectedRemote()}
              items={choices().map((d) => ({
                value: d.remote,
                title: t("Remote") + " · " + d.remote,
              }))}
              change={selectedRemote.set}
            />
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
          <View class="flex-row">
            <Check
              label="Delete remote tag"
              checked={removeRemote()}
              disabled={!w.remotes().length}
              action={() => removeRemote.set(!removeRemote())}
            />
          </View>
          <If when={removeRemote() && w.remotes().length > 1}>
            <SelectControl
              label="Choose remote"
              value={tagRemote()}
              items={w.remotes().map((remote) => ({
                value: remote,
                title: t("Remote") + " · " + remote,
              }))}
              change={tagRemote.set}
            />
          </If>
        </If>
        <If when={input}>
          <Input
            autoFocus
            selectTextOnFocus
            onCompositionChange={(e) => composing.set(e.composing)}
            accessibilityLabel={req.action === "Tag" ? "Tag name" : "Branch name"}
            placeholder={t(req.action === "Tag" ? "Tag name" : "New branch name")}
            value={name()}
            onChange={(e) => name.set(e.value)}
          />
        </If>
        <If when={req.action === "Tag"}>
          <Input
            onCompositionChange={(e) => composing.set(e.composing)}
            accessibilityLabel="Tag message"
            placeholder={t("Tag message (optional)")}
            value={message()}
            onChange={(e) => message.set(e.value)}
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
      </ModalBody>
      <ModalFooter class="flex-row justify-end items-center gap-2">
        <Button dialog label="Cancel" action={() => cancelDialog(w)} />
        <If when={req.action === "Tag" && w.remotes().length === 1}>
          <Button
            dialog
            label="Create & Push"
            disabled={disabled()}
            action={() => execute(w.remotes()[0])}
          />
        </If>
        <If when={req.action === "Tag" && w.remotes().length > 1}>
          <MenuTrigger
            text={t("Create & Push")}
            accessibilityLabel="Create & Push"
            disabled={disabled()}
            items={w.remotes().map((remote) => ({ id: remote, label: remote }))}
            onSelect={(e) => execute(e.id)}
          />
        </If>
        <Button
          dialog
          primary
          dialogKey="enter"
          dialogKeyDisabled={composing()}
          label={
            req.action === "Delete" && req.forceDelete
              ? "Force delete"
              : req.action === "Push ref"
                ? "Push"
                : req.action
          }
          tone={req.action === "Delete" && req.forceDelete ? "negative" : undefined}
          disabled={disabled()}
          action={() => execute()}
        />
      </ModalFooter>
    </View>
  );
}

export function BranchDialog(p: { w: Workbench; left: number }) {
  const w = p.w;
  const compareTo = () => {
    const value = w.dialog();
    return value && typeof value === "object" && "compareTo" in value ? value.compareTo : undefined;
  };
  const picker = () => w.dialog() === "picker" || !!compareTo();
  const pickerHeight = () => {
    const rows = Math.max(2, w.refs().filter((r) => r.kind !== "Tags").length);
    return Math.min(360, 78 + (compareTo() ? layout.button : 0) + (layout.field + 2) * rows);
  };
  return (
    <If when={w.dialog()}>
      {(value) => (
        <If when={picker()} else={<BranchConfirm w={w} request={value() as Request} />}>
          <>
            <View class="absolute inset-0" onPress={() => cancelDialog(w)} />
            <View
              class="absolute self-center shadow-lg"
              style={{
                ...surface("popover"),
                top: layout.toolbar,
                padding: 12,
                left: !compareTo() ? p.left : undefined,
                width: 324,
                maxHeight: "84%",
                height: pickerHeight(),
              }}
            >
              <BranchPicker w={w} compareTo={compareTo()} />
            </View>
          </>
        </If>
      )}
    </If>
  );
}

function BranchConfirm(p: { w: Workbench; request: Request }) {
  const composing = signal(false);
  return (
    <Modal
      label={t(p.request.action)}
      width={460}
      close={() => cancelDialog(p.w)}
      closeOnEscape={!composing()}
    >
      <Confirm w={p.w} request={p.request} composing={composing} />
    </Modal>
  );
}
