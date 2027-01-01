import { t } from "../settings/i18n";
import { context, effect, View } from "nsh";
import { ThemeScope, Toaster, toast, setTranslator } from "nsh-ui";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
import { appearance } from "../design/appearance";
import { Button } from "./Controls";

export type FeedbackKind = "success" | "warning" | "error";
type FeedbackAction = { label: string; run: () => void };
export type Notify = (
  text: string,
  kind?: FeedbackKind,
  duration?: number,
  action?: FeedbackAction,
) => void;
export const FeedbackContext = context<Notify>(() => {});

const durations = { success: 2400, warning: 4000, error: 6000 };

export function Feedback(p: { render: () => JSX.Element }) {
  const Content = p.render;
  effect(() => {
    const close = t("Dismiss"),
      loading = t("Loading…");
    setTranslator((key) => (key === "close" ? close : key === "loading" ? loading : null));
  });
  // 同一 id 的通知会更新原消息，旧 Promise 也会收到最终结果。只在关闭事件中执行当前操作一次。
  let current: FeedbackAction | undefined;
  const notify: Notify = (text, level = "success", duration, action) => {
    current = action;
    void toast(t(text), {
      id: "feedback",
      kind: level,
      duration: duration ?? durations[level],
      action: action ? { id: "run", label: t(action.label) } : null,
    });
  };
  return (
    <FeedbackContext.Provider value={notify}>
      <ThemeScope
        class="flex-1"
        tokens={{
          "toast-placement": 4,
          "toast-close-button-visible": 1,
          "toast-width": 440,
          "toast-fit": 1,
          "toast-min-width": 120,
          "toast-max-width": 440,
        }}
      >
        <ThemeScope
          class="flex-1"
          tokens={
            appearance().systemAccent
              ? {
                  primary: colors().accent,
                  "primary-foreground": colors().contrast,
                  ring: colors().accent,
                }
              : {}
          }
        >
          <Content />
        </ThemeScope>
        <Toaster
          timer
          visibleToasts={1}
          offset={{ bottom: 20 }}
          onAutoClose={() => {
            current = undefined;
          }}
          onDismiss={(event) => {
            const action = current;
            current = undefined;
            if (event.action === "run") action?.run();
          }}
        />
      </ThemeScope>
    </FeedbackContext.Provider>
  );
}

export function FeedbackExamples() {
  const notify = FeedbackContext();
  // 示例延长显示时间，便于在 Gallery 中查看和手动关闭各类通知。
  return (
    <View class="flex-row gap-2">
      <Button
        label="Success"
        icon="CircleCheck"
        action={() => notify("Copied to clipboard", "success", 10000)}
      />
      <Button
        label="Warning"
        icon="CircleAlert"
        action={() => notify("Warning", "warning", 10000)}
      />
      <Button label="Error" icon="X" action={() => notify("Could not copy", "error", 10000)} />
    </View>
  );
}
