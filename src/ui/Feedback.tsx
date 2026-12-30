import { t } from "../settings/i18n";
import { context, effect, signal, View } from "nsh";
import { ThemeScope, Toaster, toast, setTranslator } from "nsh-ui";
import type { JSX } from "nsh/types";
import { colors } from "../design/theme";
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

const appearance = {
  success: { color: "positive", surface: "addition", duration: 2400 },
  warning: { color: "modified", surface: "warningSurface", duration: 4000 },
  error: { color: "negative", surface: "removal", duration: 6000 },
} as const;

export function Feedback(p: { render: () => JSX.Element }) {
  const Content = p.render;
  const kind = signal<FeedbackKind>("success");
  const look = () => appearance[kind()];
  effect(() => {
    const close = t("Dismiss"),
      loading = t("Loading…");
    setTranslator((key) => (key === "close" ? close : key === "loading" ? loading : null));
  });
  // 同一 id 的通知会更新原消息，旧 Promise 也会收到最终结果。只在关闭事件中执行当前操作一次。
  let current: FeedbackAction | undefined;
  const notify: Notify = (text, level = "success", duration, action) => {
    current = action;
    kind.set(level);
    void toast(t(text), {
      id: "feedback",
      kind: level,
      duration: duration ?? appearance[level].duration,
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
          "toast-padding-x": 10,
          "toast-padding-y": 8,
          "toast-gap": 6,
          primary: colors().accent,
          "primary-foreground": colors().contrast,
          border: colors().line,
          foreground: colors().ink,
          background: colors().canvas,
        }}
      >
        <Content />
        <Toaster
          timer={false}
          closeStyle={{ alignSelf: "center", marginTop: 0, marginEnd: 0 }}
          visibleToasts={1}
          offset={{ bottom: 20 }}
          toastStyle={{
            backgroundColor: colors()[look().surface],
            borderColor: colors()[look().color],
          }}
          titleStyle={{ color: colors().ink }}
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
  return (
    <View class="flex-row gap-2">
      <Button label="Success" icon="CircleCheck" action={() => notify("Copied to clipboard")} />
      <Button label="Warning" icon="CircleAlert" action={() => notify("Warning", "warning")} />
      <Button label="Error" icon="X" action={() => notify("Could not copy", "error")} />
    </View>
  );
}
