import { cleanup, effect, signal, View } from "nsh";
import { DiffView, type DiffViewRef } from "nsh/base";
import type { AppContentRef, BlameSourceProps } from "app/native";
import { BlameSource } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { Segmented } from "../../ui/Segmented";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface BlameSnapshot {
  labels: Record<string, string>;
  data: {
    path: string;
    revisionLabel: string;
    returnMode: "changes" | "history";
    showDiff: boolean;
    hasError: boolean;
    linesLabel: string;
    lineCount: number;
    source: string;
    rows: [string, string][];
    selectedLine: number | null;
    patch: string | null;
    copyPatchEnabled: boolean;
    diff: {
      split: boolean;
      fold: boolean;
      wrap: boolean;
      whitespace: boolean;
      ignoreWhitespace: boolean;
      additions: number;
      deletions: number;
      hunks: number;
    };
  } | null;
}

/** TSX blame layout; the syntax colored source and attribution ruler remain AppKit-native. */
export function BlamePage(props: { api: () => AppContentRef | undefined }) {
  const state = signal<BlameSnapshot | undefined>(undefined);
  const diffRef = signal<DiffViewRef | undefined>(undefined);
  const currentHunk = signal(0);
  const hunkCount = signal(0);
  let diffKey = "";

  effect(() => {
    const data = state()?.data;
    const key = data?.showDiff
      ? `${data.path}:${data.revisionLabel}:${data.diff.ignoreWhitespace}`
      : "";
    if (key !== diffKey) {
      diffKey = key;
      currentHunk.set(data?.diff.hunks ? 1 : 0);
      hunkCount.set(data?.diff.hunks ?? 0);
    }
  });

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.blameSnapshot();
        if (active && serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          state.set(JSON.parse(serialized) as BlameSnapshot);
        }
      } catch {
        // The current repository can close while the native snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 500);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const send = (action: string, value = "") => props.api()?.blameAction(action, value);

  return <Each of={[state()]}>{() => {
    const current = state();
    const data = current?.data;
    if (!current || !data) return <View />;
    const labels = current.labels;
    const sourceProps: BlameSourceProps = {
      source: data.source,
      path: data.path,
      rowsJson: JSON.stringify(data.rows),
      selectedLine: data.selectedLine,
    };
    const returnLabel = labels[data.returnMode === "changes" ? "blame.backToChanges" : "history.backToList"];

    return (
      <View testID="blame-tsx" class="absolute inset-0 z-10 flex-col" style={{ backgroundColor: color("content") }}>
        <View class="w-full shrink-0 flex-row items-center gap-2 border-b px-3" style={{ height: metrics.diffReturnHeight, backgroundColor: color("panel"), borderColor: color("line") }}>
          <AppButton small accessibilityLabel={returnLabel} onPress={() => send("return")}><AppIcon name="chev-left" size={13} tone="secondary" /></AppButton>
          <AppText class="min-w-0 flex-1 font-mono" numberOfLines={1} textOverflow="ellipsis">{data.path}</AppText>
          <AppButton small tone="ghost" accessibilityLabel={labels["history.copySha"]} onPress={() => send("copy-revision")}><AppText size="secondary" tone="secondary">{data.revisionLabel}</AppText></AppButton>
          <AppText size="meta" tone="muted">{data.linesLabel}</AppText>
          <Segmented
            value={data.showDiff ? "diff" : "blame"}
            options={[
              { id: "blame", label: labels["blame.blame"] },
              { id: "diff", label: labels["blame.diff"] },
            ]}
            onChange={(mode) => send("toggle-diff", String(mode === "diff"))}
          />
        </View>

        {data.hasError ? (
          <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{labels["blame.error"]}</AppText></View>
        ) : data.showDiff ? (
          <View class="w-full min-h-0 flex-1 flex-col">
            <View class="w-full shrink-0 flex-row items-center gap-1 border-b px-3 py-1" style={{ borderColor: color("line") }}>
              <AppIcon name="diff" size={13} tone="muted" />
              <AppText size="secondary" tone="success" class="font-mono">+{data.diff.additions}</AppText>
              <AppText size="secondary" tone="danger" class="font-mono">−{data.diff.deletions}</AppText>
              <View class="flex-1 min-w-0" />
              <AppButton small accessibilityLabel={labels[data.diff.split ? "diff.switchToUnified" : "diff.switchToSplit"]} onPress={() => send("diff-layout", data.diff.split ? "unified" : "split")}>
                <AppText size="secondary">{labels[data.diff.split ? "history.unified" : "history.split"]}</AppText>
              </AppButton>
              <AppButton small accessibilityLabel={labels[data.diff.fold ? "diff.unfold" : "diff.fold"]} selected={data.diff.fold} onPress={() => send("diff-option", "fold")}><AppIcon name="fold" size={12} tone="muted" /></AppButton>
              <AppButton small accessibilityLabel={labels["diff.wrap"]} selected={data.diff.wrap} onPress={() => send("diff-option", "wrap")}><AppIcon name="wrap" size={12} tone="muted" /></AppButton>
              <AppButton small accessibilityLabel={labels["diff.showWhitespace"]} selected={data.diff.whitespace} onPress={() => send("diff-option", "whitespace")}><AppIcon name="space" size={12} tone="muted" /></AppButton>
              <AppButton small accessibilityLabel={labels["diff.ignoreWhitespace"]} selected={data.diff.ignoreWhitespace} onPress={() => send("diff-option", "ignore-whitespace")}><AppIcon name="filter" size={12} tone="muted" /></AppButton>
              <View class="w-px h-4" style={{ backgroundColor: color("line") }} />
              <AppText size="meta" tone="muted" class="min-w-0">{data.diff.hunks === 0
                ? labels["diff.noTextChanges"]
                : labels["diff.changePosition"].replace("%{current}", String(currentHunk() || 1)).replace("%{total}", String(hunkCount() || data.diff.hunks))}</AppText>
              <AppButton small tone="ghost" disabled={hunkCount() === 0} accessibilityLabel={labels["diff.previousChange"]} tooltip={labels["diff.previousChange"]} onPress={async () => {
                const index = await diffRef()?.previousHunk();
                if (index != null) currentHunk.set(index + 1);
              }}><AppIcon name="chev-left" size={12} tone="muted" /></AppButton>
              <AppButton small tone="ghost" disabled={hunkCount() === 0} accessibilityLabel={labels["diff.nextChange"]} tooltip={labels["diff.nextChange"]} onPress={async () => {
                const index = await diffRef()?.nextHunk();
                if (index != null) currentHunk.set(index + 1);
              }}><AppIcon name="chev-right" size={12} tone="muted" /></AppButton>
              <AppButton small tone="ghost" disabled={!data.copyPatchEnabled} accessibilityLabel={labels["diff.copy"]} tooltip={labels["diff.copy"]} onPress={() => send("copy-patch")}><AppIcon name="copy" size={12} tone="muted" /></AppButton>
            </View>
            {data.patch ? <DiffView
              ref={(ref) => diffRef.set(ref)}
              class="w-full min-h-0 flex-1"
              patch={data.patch}
              language={data.path}
              layout={data.diff.split ? "split" : "unified"}
              ignoreWhitespace={data.diff.ignoreWhitespace}
              softWrap={data.diff.wrap}
              expandAll={!data.diff.fold}
              fontSize={metrics.codeFont}
              lineHeight={metrics.codeLine}
              onStatsChange={(event) => {
                hunkCount.set(event.stats.hunks);
                if (event.stats.hunks === 0) currentHunk.set(0);
              }}
              onScroll={() => {
                void diffRef()?.currentHunk().then((index) => currentHunk.set(index == null ? 0 : index + 1));
              }}
            /> : <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{labels["diff.noTextChanges"]}</AppText></View>}
          </View>
        ) : data.lineCount === 0 ? (
          <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{labels["blame.empty"]}</AppText></View>
        ) : (
          <BlameSource
            {...sourceProps}
            onLinePress={(event) => send("focus-line", String(event.index))}
          />
        )}
      </View>
    );
  }}</Each>;
}
