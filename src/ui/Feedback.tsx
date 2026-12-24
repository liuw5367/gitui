import { t } from "../settings/i18n";
import { Hint } from "./Controls";
import { cleanup, context, signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
import { Icon } from "./Icon";
import { Button, Label } from "./Controls";

type Notify = (text: string, error?: boolean, duration?: number) => void;
export const FeedbackContext = context<Notify>(() => {});

export function Feedback(p: { render: () => JSX.Element }) {
  const Content = p.render;
  const note = signal<{ text: string; error: boolean; duration: number } | null>(null);
  let timer: number | undefined;
  function dismiss() {
    clearTimeout(timer);
    note.set(null);
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(dismiss, note()?.duration ?? 2400);
  }
  const notify: Notify = (text, error = false, duration) => {
    note.set({ text, error, duration: duration ?? (error ? 6000 : 2400) });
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
              style={{ backgroundColor: colors().ink }}
              onMouseEnter={() => clearTimeout(timer)}
              onMouseLeave={schedule}
            >
              <Icon
                name={message().error ? "CircleAlert" : "CircleCheck"}
                color={colors().canvas}
              />
              <Label text={t(message().text)} tone="canvas" bold />
              <View
                role="button"
                tooltip={<Hint label="Dismiss" />}
                accessibilityLabel="Dismiss"
                class="p-2"
                onPress={dismiss}
              >
                <Icon name="X" size={14} color={colors().canvas} />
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
      <Button label="Success" icon="CircleCheck" action={() => notify("Copied to clipboard")} />
      <Button label="Error" icon="CircleAlert" action={() => notify("Could not copy", true)} />
    </View>
  );
}
