import { cleanup, effect, Overlay, Scroll, signal, View, type ScrollRef } from "nsh";
import { Input } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { CheckRow } from "../../ui/CheckRow";
import { AppIcon } from "../../ui/Icon";
import { AppSelect } from "../../ui/Select";
import { AppText } from "../../ui/Text";
import { Segmented } from "../../ui/Segmented";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

type SyncKind = "fetch" | "pull" | "push";
type PullStrategy = "merge" | "rebase" | "ffOnly";

interface SyncDialogSnapshot {
  labels: Record<string, string>;
  data: {
    kind: SyncKind;
    path: string | null;
    remote: string;
    remoteUrl: string | null;
    branch: string;
    ahead: number;
    behind: number;
    remotes: string[];
    localBranches: string[];
    remoteBranches: string[];
    pair: [string, string] | null;
    fetch: { prune: boolean; tags: boolean; allRemotes: boolean };
    pull: { strategy: PullStrategy; autostash: boolean; autostashPop: boolean; rebaseLocal: boolean };
    push: { tags: boolean; forceWithLease: boolean; allBranches: boolean };
    destructive: boolean;
    running: boolean;
    result: { ok: boolean; output: string } | null;
    summary: string | null;
    progress: string;
    workflow: string | null;
    cancelled: boolean;
  } | null;
}

const KIND_OPTIONS = [
  { id: "fetch", labelKey: "sync.fetch" },
  { id: "pull", labelKey: "sync.pull" },
  { id: "push", labelKey: "sync.push" },
] as const;

/** TSX sync sheet; remote operations and summaries stay in the existing Rust commands. */
export function SyncDialog(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<SyncDialogSnapshot | undefined>(undefined);
  const newTarget = signal("");
  const logRef = signal<ScrollRef | undefined>(undefined);
  let lastPair = "";

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.syncPanelSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as SyncDialogSnapshot;
        snapshot.set(next);
        const pair = next.data?.pair;
        const pairKey = pair ? JSON.stringify(pair) : "";
        if (pairKey !== lastPair) {
          lastPair = pairKey;
          if (pair && !pair[1]) newTarget.set(pair[0]);
        }
        if (next.data?.progress.trim() || next.data?.result?.output.trim()) {
          logRef()?.scrollToEnd({ animated: false });
        }
      } catch {
        // The workspace can close while the native snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 200);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const send = (action: string, value = "", enabled = false) =>
    props.api()?.syncPanelAction(action, value, enabled);

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const data = current?.data;
    if (!current || !data) return <View />;
    const labels = current.labels;
    const setOption = (key: string, checked: boolean) => send("set-option", key, checked);
    const pair = data.pair;
    const source = pair?.[0] ?? "";
    const target = pair?.[1] ?? "";
    const missingSource = data.kind === "push" && (!data.remotes.length || !source || !data.localBranches.includes(source));
    const invalidTarget = data.kind === "push" && !data.push.allBranches && (!target && !newTarget().trim());
    const output = data.progress.trim() ? data.progress : data.result?.output ?? "";
    const status = data.summary ?? labels[
      data.cancelled ? "sync.cancelled"
        : data.running ? "sync.runningDetail"
          : data.result?.ok ? "sync.ok"
            : data.result ? "sync.failed"
              : "sync.ready"
    ];
    const statusTone = data.cancelled || data.running || !data.result ? "secondary" : data.result.ok ? "success" : "danger";
    const options = KIND_OPTIONS.map((option) => ({
      id: option.id,
      label: labels[option.labelKey],
      disabled: data.running && data.kind !== option.id,
    }));

    const pairChange = (nextSource: string, nextTarget: string) => {
      send("set-pair", JSON.stringify([nextSource, nextTarget]));
      if (!nextTarget) newTarget.set(nextSource);
    };
    const run = () => send("run", JSON.stringify({
      pair: data.kind === "push" && !data.push.allBranches ? pair : null,
      new_target: newTarget(),
    }));

    return (
      <Overlay
        class="z-50 flex-1 items-center justify-center"
        style={{ backgroundColor: color("overlay") }}
        onPressOutside={() => send("close")}
        onCancel={() => send("close")}
      >
        <View testID="sync-dialog-tsx" class="flex-col overflow-hidden rounded-xl border shadow-lg" style={{ width: metrics.syncSheetWidth, height: metrics.syncSheetHeight, backgroundColor: color("popover"), borderColor: color("line-strong") }}>
          <View class="w-full shrink-0 flex-row items-center gap-3 border-b px-4" style={{ height: metrics.syncHeaderHeight, borderColor: color("line") }}>
            <AppText size="secondary" class="font-semibold">{labels["sync.title"]}</AppText>
            <Segmented
              class="h-8 flex-1"
              value={data.kind}
              options={options}
              onChange={(kind) => send("open-kind", kind)}
            />
            <AppButton small tone="ghost" accessibilityLabel={labels["sync.close"]} onPress={() => send("close")}><AppText>×</AppText></AppButton>
          </View>

          <View class="w-full min-h-0 flex-1 flex-row overflow-hidden">
            <View class="h-full min-w-0 flex-1 flex-col gap-2 overflow-hidden p-4" style={{ width: metrics.syncSheetWidth / 2 - 1 }}>
              <View class="w-full min-w-0 flex-col gap-1">
                <AppText class="w-full" numberOfLines={1} textOverflow="ellipsis">{data.branch}</AppText>
                <View class="w-full min-w-0 flex-row items-center gap-2">
                  <AppText size="secondary" tone="secondary">{data.remote}</AppText>
                  {data.remoteUrl ? <AppText size="meta" tone="muted" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{data.remoteUrl}</AppText> : null}
                </View>
                {data.path ? <AppText size="meta" tone="muted" class="w-full" numberOfLines={1} textOverflow="ellipsis">{data.path}</AppText> : null}
              </View>

              {data.kind === "push" ? (
                <View class="w-full flex-col gap-2">
                  <View class="w-full flex-row items-center gap-2">
                    <AppText size="secondary" tone="secondary" class="w-24 shrink-0">{labels["sync.pushRemote"]}</AppText>
                    <AppSelect
                      accessibilityLabel={labels["sync.pushRemote"]}
                      class="min-w-0 flex-1"
                      disabled={data.running || data.remotes.length === 0}
                      items={data.remotes.map((remote) => ({ value: remote, title: remote }))}
                      value={data.remote}
                      onChange={(event) => send("set-remote", event.value ?? data.remote)}
                    />
                  </View>
                  {!data.push.allBranches && pair ? <>
                    <View class="w-full flex-row gap-2">
                      <View class="min-w-0 flex-1 flex-col gap-1">
                        <AppText size="secondary" tone="secondary">{labels["sync.sourceBranch"]}</AppText>
                        <AppSelect
                          accessibilityLabel={labels["sync.sourceBranch"]}
                          disabled={data.running || data.localBranches.length === 0}
                          items={data.localBranches.map((branch) => ({ value: branch, title: branch }))}
                          value={source}
                          onChange={(event) => pairChange(event.value ?? source, target)}
                        />
                      </View>
                      <View class="min-w-0 flex-1 flex-col gap-1">
                        <AppText size="secondary" tone="secondary">{labels["sync.targetBranch"]}</AppText>
                        <AppSelect
                          accessibilityLabel={labels["sync.targetBranch"]}
                          disabled={data.running}
                          items={[
                            ...data.remoteBranches.map((branch) => ({ value: branch, title: branch })),
                            { value: "", title: labels["sync.createTargetBranch"] },
                          ]}
                          value={target}
                          onChange={(event) => pairChange(source, event.value ?? "")}
                        />
                      </View>
                    </View>
                    {!target ? <Input
                      accessibilityLabel={labels["sync.newTargetName"]}
                      disabled={data.running}
                      value={newTarget()}
                      placeholder={labels["sync.newTargetName"]}
                      class="rounded-md border px-2 focus:border-ring"
                      style={{ height: metrics.fieldHeight, fontSize: metrics.bodyFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }}
                      onChange={(event) => newTarget.set(event.value)}
                    /> : null}
                  </> : null}
                </View>
              ) : null}

              <View class="w-full flex-col gap-1 border-t pt-2" style={{ borderColor: color("line-soft") }}>
                {data.kind === "pull" ? <>
                  <View class="w-full h-7 flex-row items-center gap-1">
                    <AppText size="secondary" tone="secondary">{labels["sync.strategy"]}</AppText>
                    <View class="flex-1" />
                    {(["merge", "rebase", "ffOnly"] as const).map((strategy) => (
                      <AppButton small disabled={data.running} tone={data.pull.strategy === strategy ? "secondary" : "ghost"} selected={data.pull.strategy === strategy} onPress={() => setOption(strategy === "merge" ? "strategyMerge" : strategy === "rebase" ? "strategyRebase" : "strategyFfOnly", true)}>
                        <AppText size="secondary">{labels[`sync.${strategy}`]}</AppText>
                      </AppButton>
                    ))}
                  </View>
                  <CheckRow label={labels["sync.optAutostash"]} checked={data.pull.autostash} disabled={data.running} onChange={(checked) => setOption("autostash", checked)} />
                  <CheckRow label={labels["sync.optAutostashPop"]} checked={data.pull.autostash && data.pull.autostashPop} disabled={data.running || !data.pull.autostash} onChange={(checked) => setOption("autostashPop", checked)} />
                  {data.pull.strategy === "rebase" ? <CheckRow label={labels["sync.optRebaseLocal"]} checked={data.pull.rebaseLocal} disabled={data.running} onChange={(checked) => setOption("rebaseLocal", checked)} /> : null}
                </> : null}
                {data.kind === "fetch" ? <>
                  <CheckRow label={labels["sync.optPrune"]} checked={data.fetch.prune} disabled={data.running} onChange={(checked) => setOption("prune", checked)} />
                  <CheckRow label={labels["sync.optTags"]} checked={data.fetch.tags} disabled={data.running} onChange={(checked) => setOption("fetchTags", checked)} />
                  <CheckRow label={labels["sync.optAllRemotes"]} checked={data.fetch.allRemotes} disabled={data.running} onChange={(checked) => setOption("allRemotes", checked)} />
                </> : null}
                {data.kind === "push" ? <>
                  <CheckRow label={labels["sync.optPushTags"]} checked={data.push.tags} disabled={data.running} onChange={(checked) => setOption("pushTags", checked)} />
                  <CheckRow label={labels["sync.optForceLease"]} checked={data.push.forceWithLease} disabled={data.running} onChange={(checked) => setOption("forceLease", checked)} />
                  {data.destructive ? <AppText size="secondary" tone="danger">{labels["sync.forceWarning"]}</AppText> : null}
                  <CheckRow label={labels["sync.optAllBranches"]} checked={data.push.allBranches} disabled={data.running} onChange={(checked) => setOption("allBranches", checked)} />
                </> : null}
              </View>

              <View class="flex-1" />
              <View class="w-full flex-row items-center gap-2">
                {data.running ? <AppButton onPress={() => send("cancel")}><AppText size="secondary">{labels["sync.cancelAction"]}</AppText></AppButton> : null}
                <AppButton class="flex-1" tone="primary" disabled={data.running || missingSource || invalidTarget} onPress={run}>
                  <AppText size="secondary" tone="inverse">{labels[data.running ? "sync.running" : data.result ? "sync.retry" : `sync.${data.kind}`]}</AppText>
                </AppButton>
              </View>
              <AppText size="secondary" tone="muted">{labels[`sync.${data.kind}Hint`]}</AppText>
            </View>

            <View class="h-full min-w-0 flex-1 flex-col gap-2 overflow-hidden border-l p-4" style={{ width: metrics.syncSheetWidth / 2 - 1, borderColor: color("line"), backgroundColor: color("panel") }}>
              <View class="w-full flex-row items-center gap-2">
                {data.running ? <AppIcon name="refresh" size={14} tone="accent" /> : null}
                <AppText size="secondary" tone="secondary" class="min-w-0 flex-1 font-semibold">{labels[data.kind === "fetch" ? "sync.remoteRefs" : data.kind === "pull" ? "sync.incoming" : "sync.activity"]}</AppText>
                {data.workflow ? <AppText size="secondary" tone="muted" class="font-mono">{data.workflow}</AppText> : null}
              </View>
              <AppText size="body" tone={statusTone} class="w-full">{status}</AppText>
              {data.running ? <View class="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: color("line-soft") }}><View class="h-full w-1/3 rounded-full" style={{ backgroundColor: color("blue") }} /></View> : null}
              <Scroll ref={(ref) => logRef.set(ref)} class="min-h-0 flex-1 rounded-md border p-2" contentClass="w-full" style={{ backgroundColor: color("content"), borderColor: color("line-soft") }}>
                {output ? <AppText selectable size="secondary" tone="secondary" class="w-full font-mono">{output}</AppText> : <AppText size="secondary" tone="muted">{labels[data.result ? "sync.emptyOutput" : "sync.noOutput"]}</AppText>}
              </Scroll>
              <AppText size="secondary" tone="muted">{labels[data.running ? "sync.background" : "sync.logHint"]}</AppText>
            </View>
          </View>

          <View class="w-full shrink-0 flex-row items-center gap-2 border-t px-4" style={{ height: metrics.syncFooterHeight, borderColor: color("line") }}>
            <View class="min-w-0 flex-1">
              {data.running || data.cancelled
                ? <AppText size="secondary" tone="muted">{labels[data.cancelled ? "sync.cancelled" : "sync.background"]}</AppText>
                : <View class="flex-row items-center gap-2">
                  <AppText size="secondary" tone={data.ahead > 0 ? "success" : "muted"}>{labels["sync.aheadCount"].replace("%{count}", String(data.ahead))}</AppText>
                  <AppText size="secondary" tone="muted">·</AppText>
                  <AppText size="secondary" tone={data.behind > 0 ? "warning" : "muted"}>{labels["sync.behindCount"].replace("%{count}", String(data.behind))}</AppText>
                </View>}
            </View>
            <AppButton onPress={() => send("close")}><AppText size="secondary">{labels["sync.close"]}</AppText></AppButton>
          </View>
        </View>
      </Overlay>
    );
  }}</Each>;
}
