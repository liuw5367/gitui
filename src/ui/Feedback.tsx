import { t } from "../settings/i18n";
import { Hint } from "./Controls";
import { cleanup, context, signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
import { Icon } from "./Icon";
import { Button, Label } from "./Controls";

export type FeedbackKind = "success" | "warning" | "error";
type FeedbackAction = { label: string; run: () => void };
export type Notify = (
  text: string,
  kind?: FeedbackKind,
  duration?: number,
  action?: FeedbackAction,
) => void;
export const FeedbackContext = context<Notify>(() => {});

const appearance = {
  success: { icon: "CircleCheck", color: "positive", surface: "addition" },
  warning: { icon: "CircleAlert", color: "modified", surface: "warningSurface" },
  error: { icon: "X", color: "negative", surface: "removal" },
} as const;

export function Feedback(p: { render: () => JSX.Element }) {
  const Content = p.render;
  const note = signal<{
    text: string;
    kind: FeedbackKind;
    duration: number;
    action?: FeedbackAction;
  } | null>(null);
  let timer: number | undefined;
  function dismiss() {
    clearTimeout(timer);
    note.set(null);
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(dismiss, note()?.duration ?? 2400);
  }
  const notify: Notify = (text, kind = "success", duration, action) => {
    note.set({
      text,
      kind,
      action,
      duration: duration ?? (kind === "error" ? 6000 : kind === "warning" ? 4000 : 2400),
    });
    schedule();
  };
  cleanup(() => clearTimeout(timer));
  return (
    <FeedbackContext.Provider value={notify}>
      <View class="flex-1">
        <Content />
        <If when={note()}>
          {(message) => (
            <View
              class="absolute self-center bottom-5 flex-row items-center gap-2 pl-3 pr-1 py-1 rounded-xl shadow-lg"
              style={{
                backgroundColor: colors()[appearance[message().kind].surface],
                borderWidth: 1,
                borderColor: colors()[appearance[message().kind].color],
              }}
              onMouseEnter={() => clearTimeout(timer)}
              onMouseLeave={schedule}
            >
              <Icon
                name={appearance[message().kind].icon}
                color={colors()[appearance[message().kind].color]}
              />
              <Label text={t(message().text)} tone="ink" bold />
              <If when={message().action}>
                {(action) => (
                  <Button
                    small
                    label={action().label}
                    action={() => {
                      const run = action().run;
                      dismiss();
                      run();
                    }}
                  />
                )}
              </If>
              <View
                role="button"
                tooltip={<Hint label="Dismiss" />}
                accessibilityLabel="Dismiss"
                class="p-2"
                onPress={dismiss}
              >
                <Icon name="X" size={14} color={colors().muted} />
              </View>
            </View>
          )}
        </If>
      </View>
    </FeedbackContext.Provider>
  );
}

export function FeedbackExamples() {
  const notify = FeedbackContext();
  return (
    <View class="flex-row gap-2">
      <Button
        label="Success"
        icon="CircleCheck"
        action={() =>
          notify("Copied to clipboard", "success", 4000, { label: "Dismiss", run: () => {} })
        }
      />
      <Button label="Warning" icon="CircleAlert" action={() => notify("Warning", "warning")} />
      <Button label="Error" icon="X" action={() => notify("Could not copy", "error")} />
    </View>
  );
}
