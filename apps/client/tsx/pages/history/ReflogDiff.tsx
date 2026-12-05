import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppText } from "../../ui/Text";
import { ReadOnlyDiff, type ReadOnlyDiffData } from "./ReadOnlyDiff";

interface DiffSnapshot {
  labels: Record<string, string>;
  data: (Omit<ReadOnlyDiffData, "backLabel" | "externalLabel" | "previousFileLabel" | "nextFileLabel" | "previousChangeLabel" | "nextChangeLabel" | "copyLabel" | "blameLabel" | "splitLabel" | "unifiedLabel" | "foldLabel" | "unfoldLabel" | "wrapLabel" | "whitespaceLabel" | "ignoreWhitespaceLabel" | "positionLabel" | "noChangesLabel" | "noTextChangesLabel" | "switchToSplitLabel" | "switchToUnifiedLabel" | "feedback" | "externalDiff" | "canBlame"> & { status: "loading" | "failed" | "loaded"; preview: boolean }) | null;
}

/** Reflog file Diff route; selection identity and patch loading stay in the Refs commands. */
export function ReflogDiff(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<DiffSnapshot | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.reflogDiffSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        snapshot.set(JSON.parse(serialized) as DiffSnapshot);
      } catch {
        // The selected Reflog row can disappear while its file patch is loading.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 250);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    if (!current?.data) return <View class="w-full h-full" />;
    const { data, labels } = current;
    if (data.preview) return <View class="w-full h-full" />;
    const label = (key: string) => labels[key] ?? key;
    if (data.status !== "loaded") {
      return (
        <View testID="reflog-diff-placeholder" class="w-full h-full min-h-0 items-center justify-center px-6">
          <AppText size="secondary" tone={data.status === "failed" ? "danger" : "muted"} class="text-center">
            {label(data.status === "failed" ? "reflog.diffFailed" : "reflog.diffLoading")}
          </AppText>
        </View>
      );
    }
    const send = (action: string, value = "", enabled = false) =>
      props.api()?.reflogDiffAction(action, value, enabled);
    const view: ReadOnlyDiffData = {
      ...data,
      backLabel: label("reflog.backToList"),
      externalLabel: label("diff.openExternal"),
      previousFileLabel: label("diff.previousFile"),
      nextFileLabel: label("diff.nextFile"),
      previousChangeLabel: label("diff.previousChange"),
      nextChangeLabel: label("diff.nextChange"),
      copyLabel: label("diff.copy"),
      blameLabel: label("files.blame"),
      splitLabel: label("history.split"),
      unifiedLabel: label("history.unified"),
      switchToSplitLabel: label("diff.switchToSplit"),
      switchToUnifiedLabel: label("diff.switchToUnified"),
      foldLabel: label("diff.fold"),
      unfoldLabel: label("diff.unfold"),
      wrapLabel: label("diff.wrap"),
      whitespaceLabel: label("diff.showWhitespace"),
      ignoreWhitespaceLabel: label("diff.ignoreWhitespace"),
      positionLabel: label("diff.changePosition"),
      noChangesLabel: label("reflog.diffEmpty"),
      noTextChangesLabel: label("diff.noTextChanges"),
      feedback: null,
      externalDiff: false,
      canBlame: false,
    };
    return <ReadOnlyDiff data={view} onAction={send} />;
  }}</Each>;
}
