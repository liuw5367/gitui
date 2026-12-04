import { cleanup, effect, signal, Scroll, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface HistoryRow {
  sha: string;
  short: string;
  summary: string;
  subtitle: string;
  selected: boolean;
}

interface BlameSnapshot {
  labels: Record<string, string>;
  data: {
    path: string;
    changesCount: number;
    history: HistoryRow[];
    historyCount: number;
    copyEnabled: boolean;
  } | null;
}

/** TSX File History inspector paired with the native Blame source surface. */
export function BlameHistoryPanel(props: { api: () => AppContentRef | undefined }) {
  const state = signal<BlameSnapshot | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.blameHistorySnapshot();
        if (active && serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          state.set(JSON.parse(serialized) as BlameSnapshot);
        }
      } catch {
        // The repository may close while the inspector snapshot is being read.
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
    if (!current || !data) return <View class="w-full h-full" />;
    const labels = current.labels;
    return (
      <View testID="blame-history-panel-tsx" class="w-full h-full min-w-0 flex-col" style={{ backgroundColor: color("panel") }}>
        <View class="w-full shrink-0 flex-row gap-1 px-3 py-2">
          <AppButton small tone="ghost" onPress={() => send("return")}><AppText size="secondary">{labels["blame.changesCount"].replace("%{count}", String(data.changesCount))}</AppText></AppButton>
          <AppButton small tone="secondary" selected><AppText size="secondary">{labels["shell.history"]}</AppText></AppButton>
        </View>
        <View class="w-full shrink-0 flex-row items-center gap-2 border-b px-2 py-2" style={{ borderColor: color("line-soft") }}>
          <AppIcon name="file" size={13} tone="muted" />
          <AppText size="meta" tone="secondary" class="min-w-0 flex-1 font-mono" numberOfLines={1} textOverflow="ellipsis">{data.path}</AppText>
          <AppText size="meta" tone="muted">{labels["blame.commits"].replace("%{count}", String(data.historyCount))}</AppText>
        </View>
        {data.history.length ? <Scroll class="min-h-0 flex-1" contentClass="w-full flex-col gap-1 px-2 py-2">
          {data.history.map((row) => <AppButton
            key={row.sha}
            tone="ghost"
            selected={row.selected}
            class="w-full flex-col items-start gap-1 px-2 py-2"
            style={[{ minHeight: 40, backgroundColor: row.selected ? color("sel") : "transparent", borderColor: "transparent" }]}
            accessibilityLabel={`${row.short} ${row.summary} ${row.subtitle}`}
            onPress={() => send("select-history", row.sha)}
          >
            <AppText size="secondary" class="w-full" numberOfLines={1} textOverflow="ellipsis">{row.summary}</AppText>
            <AppText size="meta" tone="muted" class="w-full" numberOfLines={1} textOverflow="ellipsis">{row.subtitle}</AppText>
          </AppButton>)}
        </Scroll> : <View class="w-full min-h-0 flex-1 items-center justify-center px-3"><AppText size="secondary" tone="muted" class="text-center">{labels["blame.noHistory"]}</AppText></View>}
        <View class="w-full shrink-0 flex-row items-center gap-2 border-t px-2 py-2" style={{ borderColor: color("line") }}>
          <AppButton small disabled={!data.copyEnabled} onPress={() => send("open-editor")}><AppText size="secondary">{labels["files.openInEditor"]}</AppText></AppButton>
          <View class="flex-1" />
          <AppButton small disabled={!data.copyEnabled} onPress={() => send("copy-path")}><AppText size="secondary">{labels["files.copyPath"]}</AppText></AppButton>
        </View>
      </View>
    );
  }}</Each>;
}
