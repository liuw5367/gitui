import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppField } from "../../ui/Field";
import { Section } from "../../ui/Section";
import { SettingRow } from "../../ui/SettingRow";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface ShortcutAction {
  id: string;
  scope: "global" | "repository";
  label: string;
  description: string;
  combo: string;
  keycaps: string[];
}

interface ShortcutsSnapshot {
  labels: Record<string, string>;
  actions: ShortcutAction[];
  query: string;
  recordingId: string | null;
  recordingAction: string | null;
  keycaps: string[];
  error: string | null;
  blink: boolean;
  globalCount: string;
  repositoryCount: string;
}

/** Search and edit the shared native shortcut registry. */
export function SettingsShortcuts(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<ShortcutsSnapshot | undefined>(undefined);
  const query = signal("");
  const blink = signal(true);
  let lastStableSnapshot = "";
  let lastQuery: string | undefined;
  let lastBlink: boolean | undefined;

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.settingsShortcutsSnapshot()) as ShortcutsSnapshot;
        if (!active) return;
        const { blink: nextBlink, ...stable } = next;
        const stableSnapshot = JSON.stringify(stable);
        if (stableSnapshot !== lastStableSnapshot) {
          lastStableSnapshot = stableSnapshot;
          snapshot.set(next);
        }
        if (next.query !== lastQuery) {
          lastQuery = next.query;
          query.set(next.query);
        }
        if (nextBlink !== lastBlink) {
          lastBlink = nextBlink;
          blink.set(nextBlink);
        }
      } catch {
        // Ignore a snapshot request that races with closing the Settings window.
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

  const act = (action: string, value = "") => props.api()?.settingsShortcutsAction(action, value);

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current) return <View class="w-full flex-1" />;
        const labels = current.labels;
        const needle = query().toLowerCase();
        const matches = (action: ShortcutAction) =>
          needle.length === 0 || `${action.label} ${action.combo}`.toLowerCase().includes(needle);
        const globalActions = current.actions.filter((action) => action.scope === "global" && matches(action));
        const repositoryActions = current.actions.filter((action) => action.scope === "repository" && matches(action));
        const recordingVisible = current.recordingId !== null
          && current.actions.some((action) => action.id === current.recordingId && matches(action));

        return (
          <View testID="settings-shortcuts-tsx" class="w-full flex-col">
            <View class="w-full mt-3 flex-row items-center gap-2">
              <AppField
                accessibilityLabel={labels.search}
                class="w-60"
                value={query()}
                placeholder={labels.search}
                onChange={(event) => {
                  query.set(event.value);
                  act("query", event.value);
                }}
              />
              <View class="flex-1" />
              <AppButton small onPress={() => act("restore")}>
                <AppText size="secondary">{labels.restoreDefaults}</AppText>
              </AppButton>
            </View>
            <AppText size="secondary" tone="muted" class="mt-2">{labels.recordingHint}</AppText>

            {current.recordingId && !recordingVisible ? (
              <Recorder
                labels={labels}
                action={current.recordingAction ?? current.recordingId}
                keycaps={current.keycaps}
                error={current.error}
                blink={blink()}
              />
            ) : null}

            {globalActions.length > 0 ? (
              <Section title={labels.groupGlobal} description={current.globalCount}>
                {globalActions.map((action) => (
                  <View class="w-full flex-col">
                    <ShortcutRow action={action} labels={labels} act={act} />
                    {current.recordingId === action.id ? (
                      <Recorder
                        labels={labels}
                        action={action.label}
                        keycaps={current.keycaps}
                        error={current.error}
                        blink={blink()}
                      />
                    ) : null}
                  </View>
                ))}
              </Section>
            ) : null}

            {repositoryActions.length > 0 ? (
              <Section title={labels.groupRepository} description={current.repositoryCount}>
                {repositoryActions.map((action) => (
                  <View class="w-full flex-col">
                    <ShortcutRow action={action} labels={labels} act={act} />
                    {current.recordingId === action.id ? (
                      <Recorder
                        labels={labels}
                        action={action.label}
                        keycaps={current.keycaps}
                        error={current.error}
                        blink={blink()}
                      />
                    ) : null}
                  </View>
                ))}
              </Section>
            ) : null}

            {globalActions.length === 0 && repositoryActions.length === 0 && !current.recordingId ? (
              <AppText size="secondary" tone="muted" class="mt-4">{labels.searchEmpty}</AppText>
            ) : null}
          </View>
        );
      }}
    </Each>
  );
}

function ShortcutRow(props: {
  action: ShortcutAction;
  labels: Record<string, string>;
  act: (action: string, value?: string) => void;
}) {
  return (
    <SettingRow
      title={props.action.label}
      description={props.action.description}
      control={(
        <View class="flex-row items-center gap-1">
          <KeyCaps keycaps={props.action.keycaps} unassigned={props.labels.unassigned} />
          <AppButton small tone="ghost" onPress={() => props.act("record", props.action.id)}>
            <AppText size="secondary">{props.labels.record}</AppText>
          </AppButton>
          <AppButton small tone="ghost" onPress={() => props.act("reset", props.action.id)}>
            <AppText size="secondary">{props.labels.reset}</AppText>
          </AppButton>
          <AppButton small tone="ghost" onPress={() => props.act("clear", props.action.id)}>
            <AppText size="secondary">{props.labels.clear}</AppText>
          </AppButton>
        </View>
      )}
    />
  );
}

function KeyCaps(props: { keycaps: string[]; unassigned?: string }) {
  if (props.keycaps.length === 0) {
    return <AppText size="secondary" tone="muted" class="mr-1">{props.unassigned}</AppText>;
  }
  return (
    <View class="flex-row items-center gap-1 mr-1">
      {props.keycaps.map((key) => (
        <View class="rounded border px-1" style={{ backgroundColor: color("panel"), borderColor: color("line") }}>
          <AppText size="meta" tone="secondary">{key}</AppText>
        </View>
      ))}
    </View>
  );
}

function Recorder(props: {
  labels: Record<string, string>;
  action: string;
  keycaps: string[];
  error: string | null;
  blink: boolean;
}) {
  return (
    <View class="w-full mt-1 mb-2 flex-col gap-2 rounded-lg border p-3" style={{ backgroundColor: color("accent-soft"), borderColor: color("accent-2") }}>
      <View class="flex-row items-center gap-2">
        <View class="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color("danger") }} />
        <AppText size="secondary" tone="accent" class="font-semibold">{props.labels.recordingTitle}</AppText>
        <AppText size="secondary">· {props.action}</AppText>
      </View>
      <View class="flex-row items-center gap-1">
        <KeyCaps keycaps={props.keycaps} unassigned={props.labels.unassigned} />
        <View style={{ width: 2, height: 16, backgroundColor: props.blink ? color("accent-2") : "transparent" }} />
      </View>
      <View class="flex-row items-center gap-1">
        <AppText size="secondary" tone="muted">{props.labels.pressNew}</AppText>
        <KeyCaps keycaps={["esc"]} />
        <AppText size="secondary" tone="muted">{props.labels.cancel}</AppText>
        <KeyCaps keycaps={["⌫"]} />
        <AppText size="secondary" tone="muted">{props.labels.clear}</AppText>
      </View>
      {props.error ? <AppText size="secondary" tone="danger">{props.error}</AppText> : null}
    </View>
  );
}
