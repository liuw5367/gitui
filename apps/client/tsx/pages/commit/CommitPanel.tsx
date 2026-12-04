import { cleanup, effect, signal, View } from "nsh";
import { Input } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { CheckRow } from "../../ui/CheckRow";
import { AppField } from "../../ui/Field";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";
import { Changelists } from "../changes/Changelists";

interface FeedbackSnapshot {
  log: string;
  ok: boolean;
  kind: "hooks-passed" | "hooks-failed" | "commit-failed" | "push-running" | "push-passed" | "push-failed";
  progress?: string | null;
  running: boolean;
}

interface CommitSnapshot {
  summary: string;
  description: string;
  amend: boolean;
  signoff: boolean;
  noVerify: boolean;
  pushAfter: boolean;
  forcePush: boolean;
  canCommit: boolean;
  externalMessageActive: boolean;
  externalEditorEnabled: boolean;
  feedback: FeedbackSnapshot | null;
}

interface CommitPanelSnapshot {
  labels: Record<string, string>;
  data: CommitSnapshot | null;
}

/** TSX commit controls and the Changes changelist panel. */
export function CommitPanel(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<CommitPanelSnapshot | undefined>(undefined);
  const summary = signal("");
  const description = signal("");
  let lastSummary: string | undefined;
  let lastDescription: string | undefined;

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const serialized = await api.commitPanelSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as CommitPanelSnapshot;
        snapshot.set(next);
        if (next.data && next.data.summary !== lastSummary) {
          lastSummary = next.data.summary;
          summary.set(next.data.summary);
        }
        if (next.data && next.data.description !== lastDescription) {
          lastDescription = next.data.description;
          description.set(next.data.description);
        }
      } catch {
        // A closing workspace can invalidate an in-flight snapshot.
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

  const send = (action: string, value = "", enabled = false) =>
    props.api()?.commitPanelAction(action, value, enabled);

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const data = current?.data;
    if (!current || !data) return <View class="w-full" />;
    const labels = current.labels;
    const feedback = data.feedback;
    const feedbackLabel = feedback ? labels[
      feedback.kind === "hooks-passed" ? "commit.hooksPassed"
        : feedback.kind === "hooks-failed" ? "commit.hooksFailed"
          : feedback.kind === "commit-failed" ? "commit.commitFailed"
            : feedback.kind === "push-running" ? "commit.pushRunning"
              : feedback.kind === "push-passed" ? "commit.pushPassed"
                : "commit.pushFailed"
    ] : "";
    const preview = feedback?.log.split("\n").slice(-6).join("\n") ?? "";
    const option = (name: string, checked: boolean) => send("option", name, checked);

    return (
      <View class="w-full h-full min-h-0 flex-col" style={{ backgroundColor: color("content") }}>
        <Changelists api={props.api} />
        <View testID="commit-panel-tsx" class="w-full shrink-0 flex-col gap-1.5 border-t px-3 pt-2 pb-3" style={{ borderColor: color("line") }}>
        {feedback ? (
          <View class="w-full flex-col gap-1.5 rounded-md border p-2" style={{ backgroundColor: color("content"), borderColor: feedback.ok ? color("line") : color("danger") }}>
            <View class="w-full flex-row items-center gap-1.5">
              <View class="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: !feedback.ok ? color("danger") : feedback.running ? color("warn") : color("ok") }} />
              <AppText size="secondary" tone="secondary" class="flex-1">{feedbackLabel}</AppText>
              {feedback.progress ? <AppText size="secondary" tone="muted" class="font-mono">{feedback.progress}</AppText> : null}
              <AppButton small tone="ghost" accessibilityLabel={labels["common.close"]} onPress={() => send("feedback-dismiss")}><AppText size="secondary">×</AppText></AppButton>
            </View>
            {preview ? <AppText size="secondary" tone="secondary" class="w-full font-mono">{preview}</AppText> : null}
            <View class="w-full flex-row flex-wrap items-center gap-1.5">
              {!feedback.ok && feedback.kind === "hooks-failed" ? <>
                <AppButton small onPress={() => send("commit")}><AppText size="secondary">{labels["commit.retryHooks"]}</AppText></AppButton>
                <AppButton small onPress={() => send("commit-without-hooks")}><AppText size="secondary">{labels["commit.withoutHooks"]}</AppText></AppButton>
              </> : null}
              <AppButton small onPress={() => send("hook-open")}><AppText size="secondary">{labels["commit.viewLog"]}</AppText></AppButton>
            </View>
          </View>
        ) : null}

        <AppField
          accessibilityLabel={labels["commit.summaryCompactPlaceholder"]}
          value={summary()}
          placeholder={labels["commit.summaryCompactPlaceholder"]}
          onChange={(event) => {
            summary.set(event.value);
            lastSummary = event.value;
            send("summary", event.value);
          }}
        />
        <Input
          multiline
          accessibilityLabel={labels["commit.descriptionCompactPlaceholder"]}
          value={description()}
          placeholder={labels["commit.descriptionCompactPlaceholder"]}
          class="rounded-md border p-2 focus:border-ring"
          style={{ minHeight: metrics.fieldHeight + metrics.codeLine * 2, fontSize: metrics.bodyFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }}
          onChange={(event) => {
            description.set(event.value);
            lastDescription = event.value;
            send("description", event.value);
          }}
        />

        {data.externalMessageActive || data.externalEditorEnabled ? (
          <View class="w-full flex-row items-center gap-1.5">
            <AppButton small onPress={() => send(data.externalMessageActive ? "external-import" : "external-open")}>
              <AppText size="secondary">{labels[data.externalMessageActive ? "commit.importExternalMessage" : "commit.editExternalMessage"]}</AppText>
            </AppButton>
            {data.externalMessageActive ? <AppButton small onPress={() => send("external-cancel")}><AppText size="secondary">{labels["common.cancel"]}</AppText></AppButton> : null}
          </View>
        ) : null}

        <View class="w-full flex-row items-center gap-2">
          <View class="min-w-0 flex-1 flex-col">
            <View class="w-full flex-row flex-wrap items-center gap-x-2">
              <CheckRow label={labels["commit.amendShort"]} tooltip={<AppText size="secondary">{labels["commit.amendTooltip"]}</AppText>} checked={data.amend} onChange={(checked) => option("amend", checked)} />
              <CheckRow label={labels["commit.signoffShort"]} tooltip={<AppText size="secondary">{labels["commit.signoffTooltip"]}</AppText>} checked={data.signoff} onChange={(checked) => option("signoff", checked)} />
              <CheckRow label={labels["commit.noVerifyShort"]} tooltip={<AppText size="secondary">{labels["commit.noVerifyTooltip"]}</AppText>} checked={data.noVerify} onChange={(checked) => option("noVerify", checked)} />
            </View>
            <View class="w-full flex-row flex-wrap items-center gap-x-2">
              <CheckRow label={labels["commit.pushAfterShort"]} tooltip={<AppText size="secondary">{labels["commit.pushAfterTooltip"]}</AppText>} checked={data.pushAfter} onChange={(checked) => option("pushAfter", checked)} />
              <CheckRow label={labels["commit.forcePushShort"]} tooltip={<AppText size="secondary">{labels["commit.forcePushTooltip"]}</AppText>} checked={data.forcePush} disabled={!data.pushAfter} onChange={(checked) => option("forcePush", checked)} />
            </View>
          </View>
          <AppButton tone="primary" disabled={!data.canCommit} onPress={() => send("commit")}>
            <AppText size="secondary">{labels["commit.actionShort"]}</AppText>
          </AppButton>
        </View>
        </View>
      </View>
    );
  }}</Each>;
}
