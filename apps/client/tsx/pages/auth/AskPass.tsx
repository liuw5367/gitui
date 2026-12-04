import { cleanup, effect, signal, View } from "nsh";
import { Window } from "nsh/desktop";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppField } from "../../ui/Field";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface AskPassLabels {
  title: string;
  hint: string;
  usernamePlaceholder: string;
  secretPlaceholder: string;
  submit: string;
  cancel: string;
  close: string;
}

interface AskPassSnapshot {
  open: boolean;
  id: number | null;
  prompt: string;
  secret: boolean;
  labels: AskPassLabels;
}

const emptySnapshot: AskPassSnapshot = {
  open: false,
  id: null,
  prompt: "",
  secret: false,
  labels: {
    title: "",
    hint: "",
    usernamePlaceholder: "",
    secretPlaceholder: "",
    submit: "",
    cancel: "",
    close: "",
  },
};

/** Blocking credential prompt rendered in an independent native NSH window. */
export function AskPass(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<AskPassSnapshot>(emptySnapshot);
  const closedPromptId = signal<number | null>(null);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.askpassSnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        snapshot.set(JSON.parse(raw) as AskPassSnapshot);
      } catch {
        // Ignore a stale read while the prompt or host is closing.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 100);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const current = snapshot();
  return (
    <Window
      id="askpass"
      title={current.labels.title}
      open={current.open && current.id !== closedPromptId()}
      defaultPosition="center"
      defaultSize={{ width: 480, height: 280 }}
      onOpenChange={(event) => {
        if (!event.open && current.id !== null) {
          closedPromptId.set(current.id);
          props.api()?.askpassWindowClosed(current.id);
        }
      }}
    >
      <Each of={[current.id ?? -1]}>
        {() => {
          const prompt = snapshot();
          const promptId = prompt.id;
          return prompt.open && promptId !== null ? (
            <AskPassForm
              api={props.api}
              id={promptId}
              prompt={prompt.prompt}
              secret={prompt.secret}
              labels={prompt.labels}
            />
          ) : (
            <View />
          );
        }}
      </Each>
    </Window>
  );
}

function AskPassForm(props: {
  api: () => AppContentRef | undefined;
  id: number;
  prompt: string;
  secret: boolean;
  labels: AskPassLabels;
}) {
  const value = signal("");

  effect(() => {
    // The TSX window is live now; expose its native WindowRef to Rust menus.
    props.api()?.askpassWindowOpened(props.labels.title);
  });

  const submit = () => props.api()?.askpassAnswer(props.id, value());
  const cancel = () => props.api()?.askpassCancel(props.id);
  const placeholder = props.secret
    ? props.labels.secretPlaceholder
    : props.labels.usernamePlaceholder;

  return (
    <View class="h-full w-full flex-col justify-between p-4" style={{ backgroundColor: color("content") }}>
      <View class="flex-col gap-3">
        <AppText size="secondary" class="font-medium">{props.prompt}</AppText>
        <AppText size="secondary" tone="muted">{props.labels.hint}</AppText>
        <AppField
          label={undefined}
          accessibilityLabel={placeholder}
          autoFocus
          masked={props.secret}
          value={value()}
          placeholder={placeholder}
          onChange={(event) => value.set(event.value)}
          onSubmit={(event) => props.api()?.askpassAnswer(props.id, event.text)}
        />
      </View>
      <View class="flex-row justify-end gap-2">
        <AppButton onPress={cancel}><AppText>{props.labels.cancel}</AppText></AppButton>
        <AppButton tone="primary" onPress={submit}>
          <AppText tone="secondary">{props.labels.submit}</AppText>
        </AppButton>
      </View>
    </View>
  );
}
