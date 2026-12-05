import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { color } from "../../design/colors";
import { ReadOnlyDiff, type ReadOnlyDiffData } from "./ReadOnlyDiff";

interface DiffSnapshot {
  labels: Record<string, string>;
  data: (Omit<ReadOnlyDiffData, "backLabel" | "externalLabel" | "previousFileLabel" | "nextFileLabel" | "previousChangeLabel" | "nextChangeLabel" | "copyLabel" | "blameLabel" | "splitLabel" | "unifiedLabel" | "foldLabel" | "unfoldLabel" | "wrapLabel" | "whitespaceLabel" | "ignoreWhitespaceLabel" | "positionLabel" | "noChangesLabel" | "noTextChangesLabel" | "switchToSplitLabel" | "switchToUnifiedLabel"> & { preview: boolean }) | null;
}

/** Selected commit and comparison Diff route; file navigation and Git calls remain in Rust. */
export function HistoryDiff(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<DiffSnapshot | undefined>(undefined);
  let active = true;
  let loading = false;
  const refresh = async () => {
    const api = props.api();
    if (!api || loading) return;
    loading = true;
    try {
      const next = JSON.parse(await api.historyDiffSnapshot()) as DiffSnapshot;
      if (active) snapshot.set(next);
    } catch {
      // The repository may close while the selected Diff is being read.
    } finally {
      loading = false;
    }
  };

  effect(() => {
    active = true;
    void refresh();
    cleanup(() => {
      active = false;
    });
  });

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    if (!current?.data || current.data.preview) return <View class="w-full h-full" />;
    const labels = current.labels;
    const text = (key: string) => labels[key] ?? key;
    const send = (action: string, value = "", enabled = false) => {
      props.api()?.historyDiffAction(action, value, enabled);
      if (action !== "back") setTimeout(() => void refresh(), 25);
    };
    const data: ReadOnlyDiffData = {
      ...current.data,
      backLabel: text("history.backToList"),
      externalLabel: text("diff.openExternal"),
      previousFileLabel: text("diff.previousFile"),
      nextFileLabel: text("diff.nextFile"),
      previousChangeLabel: text("diff.previousChange"),
      nextChangeLabel: text("diff.nextChange"),
      copyLabel: text("diff.copy"),
      blameLabel: text("files.blame"),
      splitLabel: text("history.split"),
      unifiedLabel: text("history.unified"),
      switchToSplitLabel: text("diff.switchToSplit"),
      switchToUnifiedLabel: text("diff.switchToUnified"),
      foldLabel: text("diff.fold"),
      unfoldLabel: text("diff.unfold"),
      wrapLabel: text("diff.wrap"),
      whitespaceLabel: text("diff.showWhitespace"),
      ignoreWhitespaceLabel: text("diff.ignoreWhitespace"),
      positionLabel: text("diff.changePosition"),
      noChangesLabel: current.data.feedback ?? text("diff.noTextChanges"),
      noTextChangesLabel: text("diff.noTextChanges"),
    };
    return <ReadOnlyDiff data={data} onAction={send} />;
  }}</Each>;
}
