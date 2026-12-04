import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { CheckRow } from "../../ui/CheckRow";
import { AppField } from "../../ui/Field";
import { AppSelect } from "../../ui/Select";
import { Section } from "../../ui/Section";
import { SettingRow } from "../../ui/SettingRow";
import { Segmented } from "../../ui/Segmented";
import { AppText } from "../../ui/Text";

interface AgentModel {
  value: string;
  title: string;
}

interface AgentSnapshot {
  labels: Record<string, string>;
  protocol: string;
  wireFormat: string;
  baseUrl: string;
  resolvedEndpoint: string;
  appKey: string;
  models: AgentModel[];
  model: string;
  temperature: string;
  maxTokens: string;
  sendDiffs: boolean;
  sendRepositoryPath: boolean;
}

/** Provider, endpoint, model, privacy and session-only key preferences. */
export function SettingsAgent(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<AgentSnapshot | undefined>(undefined);
  const baseUrl = signal("");
  const appKey = signal("");
  const temperature = signal("");
  const maxTokens = signal("");
  let lastStableSnapshot = "";
  let lastBaseUrl: string | undefined;
  let lastAppKey: string | undefined;
  let lastTemperature: string | undefined;
  let lastMaxTokens: string | undefined;

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.settingsAgentSettingsSnapshot()) as AgentSnapshot;
        if (!active) return;
        const {
          baseUrl: nextBaseUrl,
          appKey: nextAppKey,
          temperature: nextTemperature,
          maxTokens: nextMaxTokens,
          ...stable
        } = next;
        const stableSnapshot = JSON.stringify(stable);
        if (stableSnapshot !== lastStableSnapshot) {
          lastStableSnapshot = stableSnapshot;
          snapshot.set(next);
        }
        if (nextBaseUrl !== lastBaseUrl) {
          lastBaseUrl = nextBaseUrl;
          baseUrl.set(nextBaseUrl);
        }
        if (nextAppKey !== lastAppKey) {
          lastAppKey = nextAppKey;
          appKey.set(nextAppKey);
        }
        if (nextTemperature !== lastTemperature) {
          lastTemperature = nextTemperature;
          temperature.set(nextTemperature);
        }
        if (nextMaxTokens !== lastMaxTokens) {
          lastMaxTokens = nextMaxTokens;
          maxTokens.set(nextMaxTokens);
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

  const act = (action: string, value = "") => props.api()?.settingsAgentSettingsAction(action, value);

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current) return <View class="w-full flex-1" />;
        const labels = current.labels;
        return (
          <View testID="settings-agent-settings-tsx" class="w-full flex-col">
            <Section title={labels.agentProvider} description={labels.agentProviderHint}>
              <SettingRow
                title={labels.agentProtocol}
                description={labels.agentProtocolHint}
                control={(
                  <Segmented
                    class="w-60"
                    options={[
                      { id: "openai", label: labels.agentOpenAI },
                      { id: "anthropic", label: labels.agentAnthropic },
                    ]}
                    value={current.protocol}
                    onChange={(value) => act("protocol", value)}
                  />
                )}
              />
              <SettingRow
                title={labels.agentWire}
                description={labels.agentWireHint}
                control={<AppText size="secondary" tone="secondary" class="font-mono">{current.wireFormat}</AppText>}
              />
            </Section>

            <Section title={labels.agentEndpoint} description={labels.agentEndpointHint}>
              <SettingRow
                title={labels.agentBaseUrl}
                description={labels.agentBaseUrlHint}
                control={(
                  <AppField
                    accessibilityLabel={labels.agentBaseUrl}
                    class="w-72"
                    value={baseUrl()}
                    placeholder={labels.agentBaseUrlPlaceholder}
                    onChange={(event) => {
                      baseUrl.set(event.value);
                      act("base-url-draft", event.value);
                    }}
                    onBlur={() => act("base-url", baseUrl())}
                    onSubmit={() => act("base-url", baseUrl())}
                  />
                )}
              />
              <SettingRow
                title={labels.agentResolved}
                description={labels.agentResolvedHint}
                control={(
                  <AppText size="secondary" tone="secondary" class="font-mono">
                    {current.resolvedEndpoint || labels.agentResolvedEmpty}
                  </AppText>
                )}
              />
              <SettingRow
                title={labels.agentAppKey}
                description={labels.agentAppKeyHint}
                control={(
                  <AppField
                    accessibilityLabel={labels.agentAppKey}
                    class="w-72"
                    masked
                    value={appKey()}
                    placeholder={labels.agentAppKeyPlaceholder}
                    onChange={(event) => {
                      appKey.set(event.value);
                      act("app-key", event.value);
                    }}
                  />
                )}
              />
              <SettingRow
                title={labels.agentConnection}
                description={labels.agentConnectionHint}
                control={(
                  <View class="flex-row items-center gap-2">
                    <AppButton small onPress={() => act("test-connection")}>
                      <AppText size="secondary">{labels.agentTest}</AppText>
                    </AppButton>
                    <AppText size="secondary" tone="muted">{labels.agentNotTested}</AppText>
                  </View>
                )}
              />
            </Section>

            <Section title={labels.agentModelSection} description={labels.agentModelSectionHint}>
              <SettingRow
                title={labels.agentModel}
                description={labels.agentModelHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.agentModel}
                    class="w-60"
                    items={current.models}
                    value={current.model}
                    onChange={(event) => act("model", event.value ?? current.model)}
                  />
                )}
              />
              <SettingRow
                title={labels.agentTemperature}
                description={labels.agentTemperatureHint}
                control={(
                  <AppField
                    accessibilityLabel={labels.agentTemperature}
                    class="w-20"
                    value={temperature()}
                    onChange={(event) => {
                      temperature.set(event.value);
                      act("temperature-draft", event.value);
                    }}
                    onBlur={() => act("temperature", temperature())}
                    onSubmit={() => act("temperature", temperature())}
                  />
                )}
              />
              <SettingRow
                title={labels.agentMaxTokens}
                description={labels.agentMaxTokensHint}
                control={(
                  <AppField
                    accessibilityLabel={labels.agentMaxTokens}
                    class="w-24"
                    value={maxTokens()}
                    onChange={(event) => {
                      maxTokens.set(event.value);
                      act("max-tokens-draft", event.value);
                    }}
                    onBlur={() => act("max-tokens", maxTokens())}
                    onSubmit={() => act("max-tokens", maxTokens())}
                  />
                )}
              />
            </Section>

            <Section title={labels.agentPrivacy} description={labels.agentPrivacyHint}>
              <SettingRow
                title={labels.agentSendDiffs}
                description={labels.agentSendDiffsHint}
                control={(
                  <CheckRow
                    label={labels.agentSendDiffs}
                    checked={current.sendDiffs}
                    onChange={(checked) => act("send-diffs", String(checked))}
                  />
                )}
              />
              <SettingRow
                title={labels.agentSendRepositoryPath}
                description={labels.agentSendRepositoryPathHint}
                control={(
                  <CheckRow
                    label={labels.agentSendRepositoryPath}
                    checked={current.sendRepositoryPath}
                    onChange={(checked) => act("send-repository-path", String(checked))}
                  />
                )}
              />
              <SettingRow
                title={labels.agentLocalLog}
                description={labels.agentLocalLogHint}
                control={(
                  <AppButton small onPress={() => act("open-log")}>
                    <AppText size="secondary">{labels.agentOpenLog}</AppText>
                  </AppButton>
                )}
              />
            </Section>
          </View>
        );
      }}
    </Each>
  );
}
