import { pickerEscape } from "../ui/listNavigation";
import { Spinner } from "../ui/Spinner";
import { Heading, surface, shade, footer, dialogField } from "../ui/Dialog";
import { Check } from "../ui/Check";
import { command } from "../settings/commands";
import { Menu } from "nsh/desktop";
import { CommitPreview } from "./CommitPreview";
import { Hint } from "../ui/Controls";
import { t } from "../settings/i18n";
import { shortSha } from "../git/parse";
import { Scroll, View, signal, effect } from "nsh";
import { Input } from "nsh/base";
import { trackingCounts } from "../git/refs";
import type { CommitOptions } from "../ui/CommitBar";
import { colors } from "../design/theme";
import { SelectControl, Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { previewSync, refDestinations, sync, type SyncAction, type SyncRequest } from "../git/sync";
import type { Workbench } from "./workbench";

function request(
  w: Workbench,
  action: SyncAction,
  remote: string,
  autoStash = w.autoStash(),
): SyncRequest {
  const ref = w.current();
  const tracking = ref?.trackingRef;
  return {
    action,
    remote,
    ref,
    head: w.head(),
    sha: w.headSha(),
    autoStash,
    lease:
      remote === ref?.remote
        ? w.refs().find((r) => r.kind === "Remotes" && r.full === tracking)?.sha
        : undefined,
  };
}

export function commitOptions(
  w: Workbench,
  commitPush: (mode: "push" | SyncRequest) => void,
): CommitOptions | undefined {
  const remote = w.current()?.remote;
  if (!remote) return;
  const target = request(w, "Push to", remote);
  const destination = target.ref?.destination;
  if (!destination?.startsWith("refs/heads/")) return;
  const ahead = trackingCounts(target.ref?.tracking ?? "").ahead;
  return {
    upstream: remote + "/" + destination.slice("refs/heads/".length),
    ahead: w.commitState() && !w.errors().Changes && !w.files().length ? Number(ahead ?? 0) : 0,
    disabled:
      !w.canNavigate() ||
      !!w.pending() ||
      w.busy().includes("Changes") ||
      !w.remotes().includes(remote),
    canForce: !!target.lease,
    commitPush: (force) => commitPush(force ? target : "push"),
    push: (force) => {
      if (force) w.syncDialog.set({ ...target, forceInitially: true });
      else run(w, { ...target, action: "Push" });
    },
  };
}

export function SyncMenu(p: { w: Workbench; available: () => boolean }) {
  const w = p.w;
  const locked = () =>
    !!w.writing() || !!w.pending() || w.busy().includes("Changes") || !w.remotes().length;
  const upstream = () => w.remotes().find((remote) => remote === w.current()?.remote);
  const target = () => w.current()?.destination?.startsWith("refs/heads/") && upstream();
  function advanced() {
    if (!w.refs().some((r) => r.kind === "Local")) return;
    w.syncDialog.set(request(w, "Push to", upstream() ?? w.remotes()[0]));
  }
  const allowed = () => p.available() && !locked();
  const canPull = () => allowed() && !!target();
  command(
    "fetch",
    () => run(w, request(w, "Fetch", upstream() ?? w.remotes()[0])),
    () => allowed() && (!!upstream() || w.remotes().length === 1),
  );
  command("fetchAll", () => run(w, request(w, "Fetch all", "")), allowed);
  command("pull", () => w.syncDialog.set(request(w, "Pull", upstream()!, true)), canPull);
  command(
    "pullRebase",
    () => w.syncDialog.set(request(w, "Pull with rebase", upstream()!, true)),
    canPull,
  );
  command("push", advanced, () => allowed() && w.refs().some((r) => r.kind === "Local"));
  command(
    "force",
    () => w.syncDialog.set({ ...request(w, "Push to", upstream()!), forceInitially: true }),
    () => canPull() && !!request(w, "Push to", upstream()!).lease,
  );
  const buttons = [
    { label: "Fetch", icon: "Fetch" },
    { label: "Pull", icon: "MoveDownLeft" },
    { label: "Push", icon: "MoveUpRight" },
  ] as const;
  return (
    <Each of={buttons}>
      {(button) => {
        const label = button().label;
        const loading = () =>
          label === "Push"
            ? (!!w.transfer() && !w.writing().startsWith("Fetch")) ||
              ["Push", "Push to", "Force push", "Publish"].includes(w.writing())
            : w.writing().startsWith(label);
        const disabled = () =>
          locked() ||
          (label === "Pull" && !target()) ||
          (label === "Push" && !w.refs().some((r) => r.kind === "Local"));
        return (
          <View
            role="button"
            focusable
            accessibilityLabel={label + " actions"}
            accessibilityState={{ busy: loading(), disabled: disabled() }}
            disabled={disabled()}
            tooltip={<Hint label={label} />}
            class="items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            style={{ width: 28, height: 30, opacity: disabled() && !loading() ? 0.4 : 1 }}
            onPress={() => {
              if (disabled()) return;
              const remote = upstream();
              if (label === "Push" && !target()) return advanced();
              if (!remote) {
                w.notice.set("No upstream remote. Right-click Fetch to choose one.");
                return;
              }
              run(w, request(w, label, remote));
            }}
            onContextMenu={(e) => {
              if (disabled()) return;
              if (label === "Push") return advanced();
              const choose = (action: SyncAction, remote: string) => {
                if (locked()) return;
                const req = request(
                  w,
                  action,
                  remote,
                  action.startsWith("Pull") ? true : undefined,
                );
                if (action === "Fetch" || action === "Fetch all") run(w, req);
                else w.syncDialog.set(req);
              };
              const items =
                label === "Fetch"
                  ? [
                      ...w.remotes().flatMap((remote) => [
                        { label: "Fetch " + remote, onSelect: () => choose("Fetch", remote) },
                        {
                          label: "Fetch & prune " + remote + "…",
                          onSelect: () => choose("Fetch & prune", remote),
                        },
                      ]),
                      { type: "separator" as const },
                      { label: t("Fetch all"), onSelect: () => choose("Fetch all", "") },
                    ]
                  : [
                      { label: t("Pull…"), onSelect: () => choose("Pull", upstream() ?? "") },
                      {
                        label: t("Pull with rebase…"),
                        onSelect: () => choose("Pull with rebase", upstream() ?? ""),
                      },
                    ];
              void Menu.popup(items, e.pagePosition).catch((err) =>
                w.errors.update((old) => ({ ...old, Menu: String(err) })),
              );
            }}
          >
            <If when={loading()} else={<Icon name={button().icon} color={colors().ink} />}>
              <Spinner size={14} />
            </If>
          </View>
        );
      }}
    </Each>
  );
}

function run(w: Workbench, req: SyncRequest) {
  if (w.writing() || w.busy().includes("Changes")) return;
  w.syncDialog.set(null);
  const pull = req.action.startsWith("Pull");
  void w.write(
    req.action,
    async (git) => {
      const pushing =
        req.action === "Force push" ||
        req.action === "Push" ||
        req.action === "Publish" ||
        req.action === "Push to";
      // Pull 可能已进入合并、变基或储藏恢复阶段，不能按纯传输任务停止。
      const fetching = req.action.startsWith("Fetch");
      if (pushing || fetching) w.transfer.set(git);
      try {
        await sync(git, req);
      } catch (e) {
        if (fetching && git.cancelled)
          throw Error("Fetch stopped. Check remote-tracking branches before retrying.");
        if (pushing && git.cancelled) throw Error("Push stopped. Verify remote status.");
        throw e;
      }
      if (pull) w.focusAfterWrite();
    },
    !pull,
  );
}

export function SyncDialog(p: { w: Workbench }) {
  const w = p.w;
  const preview = signal<Awaited<ReturnType<typeof previewSync>> | null>(null);
  effect(() => {
    const req = w.syncDialog();
    preview.set(null);
    if (!req || req.action === "Push to" || req.action.startsWith("Fetch")) return;
    void w.read(
      "Sync preview",
      (git) => previewSync(git, req.sha, req.lease),
      (result) => preview.set(result),
    );
    return () => w.cancel("Sync preview");
  });
  return (
    <If when={w.syncDialog()}>
      {(req) => (
        <If when={req().action !== "Push to"} else={<PushDialog w={w} request={req()} />}>
          <View class="absolute inset-0" style={shade()} onPress={() => w.syncDialog.set(null)} />
          <View
            class="absolute self-center gap-3 shadow-lg"
            style={{ ...surface(), width: 460, maxHeight: "84%" }}
          >
            <Heading icon="ArrowDownUp" text={req().action + " · " + req().remote} />
            <If when={!req().action.startsWith("Fetch")}>
              <If
                when={preview()}
                else={<Label text={w.errors()["Sync preview"] || t("Loading…")} tone="muted" />}
              >
                {(data) => (
                  <>
                    <Label
                      text={
                        req().lease
                          ? t("Last fetched")
                          : t("No tracking ref · latest local commits")
                      }
                      size="small"
                      tone="muted"
                    />
                    <Label
                      text={t("Local only") + " · " + (data().counts[0] || req().head)}
                      tone="accent"
                      bold
                      size="meta"
                    />
                    <If when={data().tips.length}>
                      <CommitPreview rows={data().tips} />
                    </If>
                    <If when={data().outgoing.length}>
                      <CommitPreview rows={data().outgoing} />
                    </If>
                    <If when={req().lease}>
                      <Label
                        text={
                          t(
                            req().action === "Force push"
                              ? "Remote commits to replace"
                              : "Remote only",
                          ) +
                          " · " +
                          data().counts[1]
                        }
                        tone={req().action === "Force push" ? "negative" : "modified"}
                        bold
                        size="meta"
                      />
                      <If when={data().incoming.length}>
                        <CommitPreview rows={data().incoming} />
                      </If>
                    </If>
                  </>
                )}
              </If>
            </If>
            <If when={req().action === "Fetch & prune"}>
              <Label text={t("Remove stale remote-tracking references.")} tone="modified" />
            </If>
            <If when={req().action === "Publish"}>
              <Label text={req().head + " → " + req().remote + "/" + req().head} tone="accent" />
              <Label text={t("Set this remote branch as upstream.")} tone="muted" />
            </If>
            <If when={req().action === "Push"}>
              <Label text={req().head + " → " + req().ref?.upstream} tone="accent" />
            </If>
            <If when={req().action.startsWith("Pull")}>
              <Label text={req().ref?.upstream + " → " + req().head} tone="accent" />
              <View class="flex-row">
                <Check
                  label="Auto stash"
                  checked={!!req().autoStash}
                  action={() => w.syncDialog.set({ ...req(), autoStash: !req().autoStash })}
                />
              </View>
            </If>
            <View class="flex-row justify-end items-center gap-2" style={footer()}>
              <Button dialog label="Cancel" action={() => w.syncDialog.set(null)} />
              <Button
                dialog
                label={req().action}
                primary
                dialogKey="enter"
                action={() => run(w, req())}
              />
            </View>
          </View>
        </If>
      )}
    </If>
  );
}

function PushDialog(p: { w: Workbench; request: SyncRequest }) {
  const w = p.w;
  // Select 的触发器按内容收缩，三处统一使用等分列的实测宽度。
  const columnWidth = signal<number | undefined>(undefined);
  const branches = () => w.refs().filter((r) => r.kind === "Local");
  const source = signal(p.request.source ?? w.current() ?? branches()[0]);
  const remote = signal(p.request.remote);
  const initialTarget = (ref: NonNullable<SyncRequest["source"]>, name: string) =>
    ref.remote === name && ref.destination?.startsWith("refs/heads/")
      ? ref.destination.slice(11)
      : ref.name;
  const targetBranch = signal(source() ? initialTarget(source(), remote()) : "");
  const force = signal(!!p.request.forceInitially);
  const forcePreview = signal<Awaited<ReturnType<typeof previewSync>> | null>(null);
  const destinations = () =>
    w.refs().flatMap((r) => {
      const to = refDestinations(r, w.remotes())[0];
      return r.kind === "Remotes" && to?.remote === remote() ? [to.ref.slice(11)] : [];
    });
  const close = () => w.syncDialog.set(null);
  const composing = pickerEscape(close);
  const disabled = () =>
    !source() ||
    !targetBranch().trim() ||
    !w.remotes().includes(remote()) ||
    !!w.writing() ||
    !!w.pending();
  const current = w.current();
  const forceTarget = () =>
    current?.destination?.startsWith("refs/heads/")
      ? current.destination.slice("refs/heads/".length)
      : "";
  const canForce = () =>
    !!p.request.lease &&
    !!current?.trackingRef &&
    current.remote === remote() &&
    source()?.full === current.full &&
    !!forceTarget() &&
    targetBranch().trim() === forceTarget();
  effect(() => {
    if (!force() || !canForce()) {
      forcePreview.set(null);
      return;
    }
    void w.read(
      "Sync preview",
      (git) => previewSync(git, p.request.sha, p.request.lease),
      (result) => forcePreview.set(result),
    );
    return () => w.cancel("Sync preview");
  });
  const resetForce = () => force.set(false);
  const forceDisabled = () => disabled() || !forcePreview() || !canForce();
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute self-center gap-3 shadow-lg shrink"
        style={{ ...surface(), width: 460, maxHeight: "84%" }}
      >
        <Heading icon="ArrowDownUp" text={t("Push to remote")} />
        <Scroll class="shrink">
          <View class="gap-3">
            <View class="flex-row gap-2">
              <View
                class="flex-1 min-w-0 gap-1"
                onLayout={(e) => columnWidth.set(e.bounds.size.width)}
              >
                <Label text={t("Source branch")} size="meta" tone="muted" />
                <SelectControl
                  width={columnWidth()}
                  label="Source branch"
                  value={source()?.full ?? ""}
                  items={branches().map((r) => ({ value: r.full, title: r.name }))}
                  change={(value) => {
                    const ref = branches().find((r) => r.full === value);
                    if (ref) {
                      source.set(ref);
                      targetBranch.set(initialTarget(ref, remote()));
                      resetForce();
                    }
                  }}
                />
              </View>
              <View class="flex-1 min-w-0 gap-1">
                <Label text={t("Remote")} size="meta" tone="muted" />
                <SelectControl
                  width={columnWidth()}
                  label="Push remote"
                  value={remote()}
                  items={w.remotes().map((value) => ({ value, title: value }))}
                  change={(value) => {
                    remote.set(value);
                    if (source()) targetBranch.set(initialTarget(source(), value));
                    resetForce();
                  }}
                />
              </View>
            </View>
            <View class="gap-1">
              <Label text={t("Target branch")} size="meta" tone="muted" />
              <View class="flex-row items-center gap-2">
                <View class="flex-1 min-w-0">
                  <SelectControl
                    width={columnWidth()}
                    label="Choose target branch"
                    disabled={!destinations().length}
                    value={targetBranch()}
                    items={destinations().map((value) => ({ value, title: value }))}
                    change={(value) => {
                      targetBranch.set(value);
                      resetForce();
                    }}
                  />
                </View>
                <View class="flex-1 min-w-0">
                  <Input
                    autoFocus
                    style={dialogField()}
                    selectTextOnFocus
                    onCompositionChange={(e) => composing.set(e.composing)}
                    accessibilityLabel="Target branch"
                    value={targetBranch()}
                    onChange={(e) => {
                      targetBranch.set(e.value);
                      resetForce();
                    }}
                  />
                </View>
              </View>
            </View>
            <Label
              text={t("Type a new name to create a remote branch.")}
              size="meta"
              tone="muted"
            />
            <If when={canForce()}>
              <View class="flex-row">
                <Check
                  label="Force push with lease"
                  checked={!!force()}
                  action={() => force.set(!force())}
                />
              </View>
              <If when={force()}>
                <If
                  when={forcePreview()}
                  else={<Label text={w.errors()["Sync preview"] || t("Loading…")} tone="muted" />}
                >
                  {(data) => (
                    <>
                      <Label
                        text={t("Local only") + " · " + (data().counts[0] || p.request.head)}
                        tone="accent"
                        bold
                        size="meta"
                      />
                      <If when={data().tips.length}>
                        <CommitPreview rows={data().tips} />
                      </If>
                      <If when={data().outgoing.length}>
                        <CommitPreview rows={data().outgoing} />
                      </If>
                      <Label
                        text={t("Remote commits to replace") + " · " + data().counts[1]}
                        tone="negative"
                        bold
                        size="meta"
                      />
                      <If when={data().incoming.length}>
                        <CommitPreview rows={data().incoming} />
                      </If>
                    </>
                  )}
                </If>
                <Label
                  text={
                    shortSha(p.request.lease ?? "") +
                    " → " +
                    shortSha(p.request.sha) +
                    " · Force with lease"
                  }
                  mono
                />
              </If>
            </If>
          </View>
        </Scroll>
        <View class="flex-row items-center gap-2" style={footer()}>
          <If
            when={
              current &&
              !current.trackingRef &&
              !current.remote &&
              source()?.full === current.full &&
              targetBranch().trim() === current.name
            }
          >
            <Button
              dialog
              label="Publish with upstream"
              disabled={disabled()}
              action={() => w.syncDialog.set({ ...p.request, remote: remote(), action: "Publish" })}
            />
          </If>
          <View class="flex-1" />
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            label={force() ? "Force push" : "Push"}
            primary
            dialogKey="enter"
            dialogKeyDisabled={composing()}
            disabled={force() ? forceDisabled() : disabled()}
            action={() => {
              if (force()) {
                if (!forceDisabled())
                  run(w, {
                    ...p.request,
                    action: "Force push",
                    remote: remote(),
                    source: source(),
                    targetBranch: targetBranch().trim(),
                  });
              } else if (!disabled())
                run(w, {
                  ...p.request,
                  remote: remote(),
                  source: source(),
                  targetBranch: targetBranch().trim(),
                });
            }}
          />
        </View>
      </View>
    </>
  );
}
