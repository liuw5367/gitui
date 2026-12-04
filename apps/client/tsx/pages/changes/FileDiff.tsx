import { cleanup, effect, signal, View } from "nsh";
import { DiffView, type DiffViewRef } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface DiffSnapshot {
  labels: Record<string, string>;
  data: {
    kind: "change" | "stash";
    tabId: number;
    path: string;
    oid?: string;
    patch: string;
    fullPatch?: string | null;
    additions: number;
    deletions: number;
    hunks: number;
    hunkStaged?: boolean[];
    externalDiff?: boolean;
    split: boolean;
    fold: boolean;
    wrap: boolean;
    whitespace: boolean;
    ignoreWhitespace: boolean;
    preview: boolean;
    nativeEditor: boolean;
  } | null;
}

function showWhitespace(patch: string) {
  return patch.split(/(?<=\n)/).map((line) => {
    const content = line.endsWith("\n") ? line.slice(0, -1) : line;
    const isCode = (content.startsWith("+") && !content.startsWith("+++"))
      || (content.startsWith("-") && !content.startsWith("---"))
      || content.startsWith(" ");
    if (!isCode) return line;
    const marked = `${content[0]}${content.slice(1).replaceAll(" ", "·").replaceAll("\t", "⇥")}`;
    return line.endsWith("\n") ? `${marked}\n` : marked;
  }).join("");
}

/** TSX owner of the Changes Diff page; Git and worktree operations stay in Rust commands. */
export function FileDiff(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<DiffSnapshot | undefined>(undefined);
  const diffRef = signal<DiffViewRef | undefined>(undefined);
  const currentHunk = signal(0);
  const hunkCount = signal(0);
  let active = true;
  let loading = false;
  let lastSnapshot = "";

  effect(() => {
    active = true;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.changesDiffSnapshot();
        if (active && serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          const next = JSON.parse(serialized) as DiffSnapshot;
          snapshot.set(next);
          hunkCount.set(next.data?.hunks ?? 0);
          if (!next.data?.hunks) currentHunk.set(0);
          else currentHunk.set(Math.min(currentHunk(), next.data.hunks) || 1);
        }
      } catch {
        // A repository may close while the snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 300);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const send = (action: string, value = "", index = 0, enabled = false) =>
    props.api()?.changesDiffAction(action, value, index, enabled);

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const data = current?.data;
    if (!current || !data || data.preview || data.nativeEditor) return <View />;
    const labels = current.labels;
    const label = (key: string) => labels[key] ?? key;
    const patchSource = data.fold ? data.patch : (data.fullPatch || data.patch);
    const patch = data.whitespace ? showWhitespace(patchSource) : patchSource;
    const showStats = data.hunks > 0 && patch.trim().length > 0;
    const activeHunk = currentHunk();
    const isStash = data.kind === "stash";
    const backLabel = label(isStash ? "stash.backToChanges" : "history.backToList");
    const go = async (direction: "previous" | "next") => {
      const index = await diffRef()?.[direction === "previous" ? "previousHunk" : "nextHunk"]();
      if (index !== undefined && index !== null) currentHunk.set(index + 1);
    };
    const staged = data.hunkStaged ?? [];
    const stageable = !isStash;

    return (
      <View testID="changes-file-diff-tsx" class="absolute inset-0 z-10 flex-col" style={{ backgroundColor: color("content") }}>
        <View class="w-full shrink-0 flex-row items-center gap-2 border-b px-3" style={{ height: metrics.diffReturnHeight, backgroundColor: color("panel"), borderColor: color("line") }}>
          <AppButton small accessibilityLabel={backLabel} tooltip={backLabel} onPress={() => send("back")}>
            <AppIcon name="chev-left" size={13} tone="secondary" />
          </AppButton>
          <AppIcon name={isStash ? "archive" : "file"} size={13} tone="muted" />
          <AppText class="min-w-0 flex-1 font-mono" numberOfLines={1} textOverflow="ellipsis">{data.path}</AppText>
          {data.externalDiff && !isStash ? <AppButton small onPress={() => send("open-external", data.path)}><AppText size="secondary">{label("diff.openExternal")}</AppText></AppButton> : null}
          {!isStash ? <AppButton small onPress={() => send(data.nativeEditor ? "review-diff" : "edit-working-file", data.path)}><AppText size="secondary">{label(data.nativeEditor ? "diff.reviewWorkingFile" : "diff.editWorkingFile")}</AppText></AppButton> : null}
        </View>

        <View class="w-full shrink-0 flex-row items-center gap-1 border-b px-3 py-1" style={{ borderColor: color("line") }}>
          <AppIcon name="diff" size={13} tone="muted" />
          <AppText size="secondary" tone="success" class="font-mono">+{data.additions}</AppText>
          <AppText size="secondary" tone="danger" class="font-mono">−{data.deletions}</AppText>
          <View class="min-w-0 flex-1" />
          <AppButton small selected={data.split} accessibilityLabel={label(data.split ? "diff.switchToUnified" : "diff.switchToSplit")} onPress={() => send("layout", "", 0, !data.split)}>
            <AppText size="secondary">{label(data.split ? "history.split" : "history.unified")}</AppText>
          </AppButton>
          <View class="mx-1 h-4 w-px" style={{ backgroundColor: color("line") }} />
          <AppButton small selected={!data.fold} accessibilityLabel={label(data.fold ? "diff.unfold" : "diff.fold")} tooltip={label(data.fold ? "diff.unfold" : "diff.fold")} onPress={() => send("option", "fold")}><AppIcon name="fold" size={12} tone="muted" /></AppButton>
          <AppButton small selected={data.wrap} accessibilityLabel={label("diff.wrap")} tooltip={label("diff.wrap")} onPress={() => send("option", "wrap")}><AppIcon name="wrap" size={12} tone="muted" /></AppButton>
          <AppButton small selected={data.whitespace} accessibilityLabel={label("diff.showWhitespace")} tooltip={label("diff.showWhitespace")} onPress={() => send("option", "whitespace")}><AppIcon name="space" size={12} tone="muted" /></AppButton>
          <AppButton small selected={data.ignoreWhitespace} accessibilityLabel={label("diff.ignoreWhitespace")} tooltip={label("diff.ignoreWhitespace")} onPress={() => send("option", "ignore-whitespace")}><AppIcon name="filter" size={12} tone="muted" /></AppButton>
          <View class="mx-1 h-4 w-px" style={{ backgroundColor: color("line") }} />
          <AppText size="meta" tone="muted" class="min-w-0">{showStats
            ? label("diff.changePosition").replace("%{current}", String(activeHunk || 1)).replace("%{total}", String(hunkCount() || data.hunks))
            : label(isStash ? "stash.diffEmpty" : (data.patch.trim() ? "diff.noTextChanges" : "changes.selectFile"))}</AppText>
          <AppButton small tone="ghost" disabled={!showStats || activeHunk <= 1} accessibilityLabel={label("diff.previousChange")} tooltip={label("diff.previousChange")} onPress={() => void go("previous")}><AppIcon name="chev-left" size={12} tone="muted" /></AppButton>
          <AppButton small tone="ghost" disabled={!showStats || activeHunk >= data.hunks} accessibilityLabel={label("diff.nextChange")} tooltip={label("diff.nextChange")} onPress={() => void go("next")}><AppIcon name="chev-right" size={12} tone="muted" /></AppButton>
          <AppButton small tone="ghost" disabled={!data.patch.trim()} accessibilityLabel={label("diff.copy")} tooltip={label("diff.copy")} onPress={() => send("copy-patch", data.patch)}><AppIcon name="copy" size={12} tone="muted" /></AppButton>
          {!isStash ? <AppButton small tone="ghost" accessibilityLabel={label("files.blame")} tooltip={label("files.blame")} onPress={() => send("open-blame", data.path)}><AppIcon name="history" size={12} tone="muted" /></AppButton> : null}
        </View>

        {patch.trim().length === 0
          ? <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{label(isStash ? "stash.diffEmpty" : "diff.noTextChanges")}</AppText></View>
          : <DiffView
            ref={(ref) => diffRef.set(ref)}
            class="w-full min-h-0 flex-1"
            patch={patch}
            language={data.path}
            layout={data.split ? "split" : "unified"}
            ignoreWhitespace={data.ignoreWhitespace}
            softWrap={data.wrap}
            expandAll={!data.fold}
            fontSize={metrics.codeFont}
            lineHeight={metrics.codeLine}
            renderHunkActions={stageable ? (hunk) => {
              const isStaged = staged[hunk.index] ?? false;
              const actionLabel = label(isStaged ? "changes.unstage" : "changes.stage");
              return <View class="flex-row items-center gap-1 rounded border px-1" style={{ backgroundColor: color("panel"), borderColor: color("line") }}>
                <AppButton small onPress={() => send(isStaged ? "unstage-hunk" : "stage-hunk", "", hunk.index)}><AppText size="meta">{actionLabel}</AppText></AppButton>
                <AppButton small tone="ghost" accessibilityLabel={label("changes.revert")} tooltip={label("changes.revert")} onPress={() => send("discard-hunk", "", hunk.index)}><AppIcon name="discard" size={11} tone="muted" /></AppButton>
              </View>;
            } : undefined}
            onStatsChange={(event) => {
              hunkCount.set(event.stats.hunks);
              if (event.stats.hunks === 0) currentHunk.set(0);
            }}
            onScroll={() => {
              void diffRef()?.currentHunk().then((index) => currentHunk.set(index == null ? 0 : index + 1));
            }}
          />}
      </View>
    );
  }}</Each>;
}
