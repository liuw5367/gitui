import { cleanup, effect, signal, Scroll, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppDialog } from "../../ui/Dialog";
import { AppIcon } from "../../ui/Icon";
import { AppSelect } from "../../ui/Select";
import { AppText } from "../../ui/Text";
import { TextArea } from "../../ui/TextInput";
import { color } from "../../design/colors";

interface RewriteDialogSnapshot {
  kind: "reword" | "squash";
  title: string;
  action: string;
  message: string;
  blocker: string | null;
  error: string | null;
  range: string;
  commits: { sha: string; summary: string }[];
}

interface RebaseTodoSnapshot {
  branch: string;
  hint: string;
  error: string | null;
  canSubmit: boolean;
  rows: { sha: string; subject: string; action: "pick" | "fixup" | "drop" }[];
}

interface CommitDialogSnapshot {
  labels: Record<string, string>;
  data: {
    hookLog: { log: string } | null;
    rewrite: RewriteDialogSnapshot | null;
    rebaseTodo: RebaseTodoSnapshot | null;
  };
}

/** Global Commit dialogs that must stay mounted when the workspace mode changes. */
export function CommitDialogs(props: { api: () => AppContentRef | undefined }) {
  const state = signal<CommitDialogSnapshot | undefined>(undefined);
  const rewriteMessage = signal("");
  let lastRewriteMessage: string | undefined;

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
          const next = JSON.parse(serialized) as CommitDialogSnapshot;
          state.set(next);
          if (next.data.rewrite && next.data.rewrite.message !== lastRewriteMessage) {
            lastRewriteMessage = next.data.rewrite.message;
            rewriteMessage.set(next.data.rewrite.message);
          }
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

  const send = (action: string, value = "", index = 0) => props.api()?.commitDialogsAction(action, value, index);

  return <Each of={[state()]}>{() => {
    const current = state();
    const data = current?.data;
    if (!current || !data) return <View />;
    const labels = current.labels;
    const hookLog = data.hookLog;
    const rewrite = data.rewrite;
    const rebaseTodo = data.rebaseTodo;
    return (
      <>
        {hookLog ? <AppDialog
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
            <AppText selectable size="secondary" tone="secondary" class="w-full font-mono">{hookLog.log}</AppText>
          </Scroll>
        </AppDialog> : null}

        {rewrite ? <AppDialog
          title={rewrite.title}
          width={480}
          dismissable
          closeLabel={labels["common.close"]}
          onClose={() => send("rewrite-close")}
          footer={(
            <>
              <AppButton onPress={() => send("rewrite-close")}><AppText>{labels["common.cancel"]}</AppText></AppButton>
              <AppButton tone="primary" disabled={Boolean(rewrite.blocker) || !rewriteMessage().trim()} onPress={() => send("rewrite-submit")}><AppText>{rewrite.action}</AppText></AppButton>
            </>
          )}
        >
          <View class="w-full flex-col gap-2">
            {rewrite.commits.length ? <Scroll class="w-full max-h-40" contentClass="w-full flex-col gap-1">
              {rewrite.range ? <AppText size="secondary" tone="muted">{rewrite.range}</AppText> : null}
              {rewrite.commits.map((commit) => <AppText size="secondary" tone="secondary" class="w-full">{commit.sha} · {commit.summary}</AppText>)}
            </Scroll> : null}
            <TextArea
              accessibilityLabel={labels["rewrite.placeholder"]}
              value={rewriteMessage()}
              placeholder={labels["rewrite.placeholder"]}
              rows={4}
              onChange={(event) => {
                rewriteMessage.set(event.value);
                lastRewriteMessage = event.value;
                send("rewrite-message", event.value);
              }}
            />
            {rewrite.blocker ? <AppText size="secondary" tone="warning">{rewrite.blocker}</AppText> : null}
            {rewrite.error ? <AppText size="secondary" tone="danger">{rewrite.error}</AppText> : null}
          </View>
        </AppDialog> : null}

        {rebaseTodo ? <AppDialog
          title={labels["rewrite.rebaseTitle"]}
          width={620}
          height={500}
          dismissable
          closeLabel={labels["common.close"]}
          onClose={() => send("rebase-close")}
          footer={(
            <>
              <AppButton onPress={() => send("rebase-close")}><AppText>{labels["common.cancel"]}</AppText></AppButton>
              <AppButton tone="primary" disabled={!rebaseTodo.canSubmit} onPress={() => send("rebase-submit")}><AppText>{labels["rewrite.rebaseAction"]}</AppText></AppButton>
            </>
          )}
        >
          <View class="w-full h-full min-h-0 flex-col gap-2">
            <AppText size="secondary" tone="muted">{rebaseTodo.hint}</AppText>
            <Scroll class="w-full flex-1 min-h-0" contentClass="w-full flex-col">
              {rebaseTodo.rows.map((row, index) => <View class="w-full flex-row items-center gap-2 border-b px-2 py-1.5" style={{ borderColor: color("line-soft") }}>
                <AppText size="secondary" tone="muted" class="w-16 shrink-0 font-mono">{row.sha}</AppText>
                <AppText size="secondary" tone={row.action === "drop" ? "danger" : row.action === "pick" ? "primary" : "secondary"} class="min-w-0 flex-1">{row.subject}</AppText>
                <AppSelect
                  accessibilityLabel={`${row.sha} ${labels["rewrite.rebaseTitle"]}`}
                  class="w-24"
                  items={[
                    { value: "pick", title: labels["rewrite.rebasePick"] },
                    { value: "fixup", title: labels["rewrite.rebaseFixup"] },
                    { value: "drop", title: labels["rewrite.rebaseDrop"] },
                  ]}
                  value={row.action}
                  onChange={(event) => send("rebase-action", event.value ?? "pick", index)}
                />
                <AppButton small tone="ghost" accessibilityLabel={labels["rewrite.rebaseMoveUp"]} disabled={index === 0} onPress={() => send("rebase-move-up", "", index)}><AppIcon name="up" size={12} tone="muted" /></AppButton>
                <AppButton small tone="ghost" accessibilityLabel={labels["rewrite.rebaseMoveDown"]} disabled={index + 1 === rebaseTodo.rows.length} onPress={() => send("rebase-move-down", "", index)}><AppIcon name="down" size={12} tone="muted" /></AppButton>
              </View>)}
            </Scroll>
            {rebaseTodo.error ? <AppText size="secondary" tone="danger">{rebaseTodo.error}</AppText> : null}
          </View>
        </AppDialog> : null}
      </>
    );
  }}</Each>;
}
