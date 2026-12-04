import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { CheckRow } from "../../ui/CheckRow";
import { AppField } from "../../ui/Field";
import { AppSelect } from "../../ui/Select";
import { Segmented } from "../../ui/Segmented";
import { Section } from "../../ui/Section";
import { SettingRow } from "../../ui/SettingRow";
import { AppText } from "../../ui/Text";

interface GeneralSnapshot {
  labels: Record<string, string>;
  language: string;
  theme: string;
  updateMode: string;
  restoreSession: boolean;
  dateFormat: string;
  datePattern: string;
  datePreview: string;
  identityName: string;
  identityEmail: string;
  identityUseGlobal: boolean;
  hasRepository: boolean;
  fileTree: boolean;
  mergeEmptyDirs: boolean;
  compactSingleChild: boolean;
  versionStatus: string;
}

/** General preferences rendered in the app's native Settings window. */
export function SettingsGeneral(props: { api: () => AppContentRef | undefined }) {
  const state = signal<GeneralSnapshot | undefined>(undefined);
  const datePreview = signal("");
  const identityName = signal("");
  const identityEmail = signal("");
  const datePattern = signal("");
  let lastStableSnapshot = "";
  let lastIdentity = "";
  let lastPattern: string | undefined;

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.settingsGeneralSnapshot()) as GeneralSnapshot;
        if (!active) return;
        const { datePreview: preview, ...stable } = next;
        const stableSnapshot = JSON.stringify(stable);
        if (stableSnapshot !== lastStableSnapshot) {
          lastStableSnapshot = stableSnapshot;
          state.set(next);
        }
        datePreview.set(preview);
        const nextIdentity = `${next.identityName}\u0000${next.identityEmail}`;
        if (nextIdentity !== lastIdentity) {
          lastIdentity = nextIdentity;
          identityName.set(next.identityName);
          identityEmail.set(next.identityEmail);
        }
        if (next.datePattern !== lastPattern) {
          lastPattern = next.datePattern;
          datePattern.set(next.datePattern);
        }
      } catch {
        // Drop a stale snapshot if the Settings window is closing.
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

  const act = (action: string, value = "", second = "") =>
    props.api()?.settingsGeneralAction(action, value, second);

  return (
    <Each of={[state()]}>
      {() => {
        const current = state();
        if (!current) return <View class="w-full flex-1" />;
        const labels = current.labels;
        return (
          <View testID="settings-general-tsx" class="w-full flex-col">
            <Section title={labels.updates} description={labels.updatesHint}>
              <SettingRow
                title={labels.checkForUpdates}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.checkForUpdates}
                    class="w-52"
                    items={[
                      { value: "auto", title: labels.updatesAuto },
                      { value: "manual", title: labels.updatesManual },
                      { value: "never", title: labels.updatesNever },
                    ]}
                    value={current.updateMode}
                    onChange={(event) => act("update-mode", event.value ?? "manual")}
                  />
                )}
              />
              <SettingRow
                title={labels.status}
                control={(
                  <View class="flex-row items-center gap-2">
                    <AppText size="secondary" tone="muted">{current.versionStatus}</AppText>
                    <AppButton small onPress={() => act("check-updates")}>
                      <AppText size="secondary">{labels.checkNow}</AppText>
                    </AppButton>
                  </View>
                )}
              />
            </Section>

            <Section title={labels.appearance} description={labels.appearanceHint}>
              <SettingRow
                title={labels.theme}
                description={labels.themeHint}
                control={(
                  <Segmented
                    class="w-64"
                    options={[
                      { id: "light", label: labels.themeLight },
                      { id: "dark", label: labels.themeDark },
                      { id: "system", label: labels.themeAuto },
                    ]}
                    value={current.theme}
                    onChange={(value) => act("theme", value)}
                  />
                )}
              />
            </Section>

            <Section title={labels.language} description={labels.languageHint}>
              <SettingRow
                title={labels.language}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.language}
                    class="w-52"
                    items={[
                      { value: "en", title: labels.languageEnglish },
                      { value: "zh-Hans", title: labels.languageChinese },
                    ]}
                    value={current.language}
                    onChange={(event) => act("language", event.value ?? current.language)}
                  />
                )}
              />
            </Section>

            <Section title={labels.onLaunch} description={labels.onLaunchHint}>
              <SettingRow
                title={labels.launchBehavior}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.launchBehavior}
                    class="w-52"
                    items={[
                      { value: "restore", title: labels.restoreSession },
                      { value: "welcome", title: labels.showWelcome },
                    ]}
                    value={current.restoreSession ? "restore" : "welcome"}
                    onChange={(event) => act("launch", event.value ?? "welcome")}
                  />
                )}
              />
            </Section>

            <Section title={labels.dates} description={labels.datesHint}>
              <SettingRow
                title={labels.dateFormat}
                description={labels.dateFormatHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.dateFormat}
                    class="w-52"
                    items={[
                      { value: "relative", title: labels.dateRelative },
                      { value: "absolute", title: labels.dateAbsolute },
                      { value: "system", title: labels.dateSystem },
                      { value: "custom", title: labels.dateCustom },
                    ]}
                    value={current.dateFormat}
                    onChange={(event) => act("date-style", event.value ?? "system")}
                  />
                )}
              />
              <SettingRow
                title={labels.datePattern}
                description={labels.datePatternHint}
                control={(
                  <View class="flex-row items-center gap-2">
                    <AppField
                      accessibilityLabel={labels.datePattern}
                      class="w-52"
                      value={datePattern()}
                      placeholder={labels.datePatternHint}
                      onChange={(event) => datePattern.set(event.value)}
                      onBlur={() => act("date-pattern", datePattern())}
                      onSubmit={() => act("date-pattern", datePattern())}
                    />
                    <Each of={[datePreview()]}>{() => <AppText size="secondary" tone="muted">{datePreview()}</AppText>}</Each>
                  </View>
                )}
              />
            </Section>

            <Section title={labels.identity} description={labels.identityHint}>
              <SettingRow
                title={labels.name}
                control={(
                  <AppField
                    accessibilityLabel={labels.name}
                    class="w-52"
                    disabled={!current.hasRepository || current.identityUseGlobal}
                    value={identityName()}
                    placeholder={labels.namePlaceholder}
                    onChange={(event) => identityName.set(event.value)}
                    onBlur={() => act("identity", identityName(), identityEmail())}
                    onSubmit={() => act("identity", identityName(), identityEmail())}
                  />
                )}
              />
              <SettingRow
                title={labels.email}
                control={(
                  <AppField
                    accessibilityLabel={labels.email}
                    class="w-52"
                    disabled={!current.hasRepository || current.identityUseGlobal}
                    value={identityEmail()}
                    placeholder={labels.emailPlaceholder}
                    onChange={(event) => identityEmail.set(event.value)}
                    onBlur={() => act("identity", identityName(), identityEmail())}
                    onSubmit={() => act("identity", identityName(), identityEmail())}
                  />
                )}
              />
              <SettingRow
                title={labels.useGlobalConfig}
                description={labels.useGlobalConfigHint}
                control={(
                  <CheckRow
                    label={labels.useGlobalConfig}
                    checked={current.identityUseGlobal}
                    disabled={!current.hasRepository}
                    onChange={(checked) => act("identity-global", String(checked))}
                  />
                )}
              />
            </Section>

            <Section title={labels.fileTree} description={labels.fileTreeHint}>
              <SettingRow
                title={labels.groupByFolder}
                description={labels.groupByFolderHint}
                control={(
                  <CheckRow
                    label={labels.groupByFolder}
                    checked={current.fileTree}
                    onChange={(checked) => act("file-tree", String(checked))}
                  />
                )}
              />
              <SettingRow
                title={labels.mergeEmptyDirs}
                description={labels.mergeEmptyDirsHint}
                control={(
                  <CheckRow
                    label={labels.mergeEmptyDirs}
                    checked={current.mergeEmptyDirs}
                    onChange={(checked) => act("merge-empty-dirs", String(checked))}
                  />
                )}
              />
              <SettingRow
                title={labels.compactSingleChild}
                description={labels.compactSingleChildHint}
                control={(
                  <CheckRow
                    label={labels.compactSingleChild}
                    checked={current.compactSingleChild}
                    onChange={(checked) => act("compact-single-child", String(checked))}
                  />
                )}
              />
            </Section>
          </View>
        );
      }}
    </Each>
  );
}
