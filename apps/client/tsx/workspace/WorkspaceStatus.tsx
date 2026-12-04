import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../ui/Button";
import { AppIcon } from "../ui/Icon";
import { AppText } from "../ui/Text";

interface WorkspaceStatusSnapshot {
  state: { kind: "ready" | "loading" | "empty" | "error"; detail: string };
  labels: {
    errorTitle: string;
    retry: string;
    close: string;
    empty: string;
    loading: string;
  };
}

/** Empty, loading and recoverable repository states for the center workspace panel. */
export function WorkspaceStatus(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<WorkspaceStatusSnapshot | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.workspaceStatusSnapshot()) as WorkspaceStatusSnapshot;
        if (active) snapshot.set(next);
      } catch {
        // The native window may close while a snapshot is in flight.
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

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current || current.state.kind === "ready") return <View class="w-full flex-1" />;
        if (current.state.kind === "loading") {
          return (
            <View testID="workspace-status-loading" class="w-full flex-1 items-center justify-center">
              <AppText tone="muted">{current.labels.loading}</AppText>
            </View>
          );
        }
        if (current.state.kind === "error") {
          return (
            <View testID="workspace-status-error" class="w-full flex-1 items-center justify-center gap-3 px-6">
              <AppIcon name="info" size={20} tone="danger" />
              <AppText size="body" class="font-semibold">{current.labels.errorTitle}</AppText>
              <AppText size="secondary" tone="secondary" class="text-center">{current.state.detail}</AppText>
              <View class="flex-row items-center gap-2">
                <AppButton onPress={() => props.api()?.workspaceStatusAction("retry")}>
                  <AppText size="secondary">{current.labels.retry}</AppText>
                </AppButton>
                <AppButton onPress={() => props.api()?.workspaceStatusAction("close")}>
                  <AppText size="secondary">{current.labels.close}</AppText>
                </AppButton>
              </View>
            </View>
          );
        }
        return (
          <View testID="workspace-status-empty" class="w-full flex-1 items-center justify-center">
            <AppText tone="muted">{current.labels.empty}</AppText>
          </View>
        );
      }}
    </Each>
  );
}
