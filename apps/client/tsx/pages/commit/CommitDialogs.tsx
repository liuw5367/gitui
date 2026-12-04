import { cleanup, effect, signal, Scroll, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppDialog } from "../../ui/Dialog";
import { AppText } from "../../ui/Text";

interface CommitDialogSnapshot {
  labels: Record<string, string>;
  data: { open: boolean; log: string } | null;
}

/** Global Commit dialogs that must stay mounted when the workspace mode changes. */
export function CommitDialogs(props: { api: () => AppContentRef | undefined }) {
  const state = signal<CommitDialogSnapshot | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const serialized = await api.commitDialogsSnapshot();
        if (active && serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          state.set(JSON.parse(serialized) as CommitDialogSnapshot);
        }
      } catch {
        // Ignore a pending request after the main window starts closing.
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

  const send = (action: string) => props.api()?.commitDialogsAction(action);

  return <Each of={[state()]}>{() => {
    const current = state();
    const dialog = current?.data;
    if (!current || !dialog?.open) return <View />;
    const labels = current.labels;
    return (
      <AppDialog
        title={labels["commit.logTitle"]}
        width={560}
        height={420}
        dismissable
        closeLabel={labels["common.close"]}
        onClose={() => send("close-hook-log")}
        footer={(
          <>
            <AppButton onPress={() => send("copy-hook-log")}><AppText>{labels["common.copy"]}</AppText></AppButton>
            <AppButton tone="primary" onPress={() => send("close-hook-log")}><AppText>{labels["common.close"]}</AppText></AppButton>
          </>
        )}
      >
        <Scroll class="min-h-0 flex-1" contentClass="w-full">
          <AppText selectable size="secondary" tone="secondary" class="w-full font-mono">{dialog.log}</AppText>
        </Scroll>
      </AppDialog>
    );
  }}</Each>;
}
