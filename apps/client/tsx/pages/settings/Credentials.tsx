import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { CheckRow } from "../../ui/CheckRow";
import { AppField } from "../../ui/Field";
import { AppSelect } from "../../ui/Select";
import { Section } from "../../ui/Section";
import { SettingRow } from "../../ui/SettingRow";
import { AppText } from "../../ui/Text";

interface SshKey {
  name: string;
  fingerprint: string;
  pathDisplay: string;
  publicName: string;
}

interface CredentialsSnapshot {
  labels: Record<string, string>;
  credentialHelper: string;
  sshForRemotes: boolean;
  sshKeys: SshKey[];
  externalEditor: string;
  diffTool: string;
  mergeTool: string;
  terminal: string;
  editorForMessages: boolean;
  proxyMode: string;
  proxyUrl: string;
  verifySsl: boolean;
  systemGitConfig: boolean;
}

/** Git credentials, SSH key copies, external tools and network settings. */
export function SettingsCredentials(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<CredentialsSnapshot | undefined>(undefined);
  const proxyUrl = signal("");
  let lastStableSnapshot = "";
  let lastProxyUrl: string | undefined;

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.settingsCredentialsSnapshot()) as CredentialsSnapshot;
        if (!active) return;
        const { proxyUrl: nextProxyUrl, ...stable } = next;
        const stableSnapshot = JSON.stringify(stable);
        if (stableSnapshot !== lastStableSnapshot) {
          lastStableSnapshot = stableSnapshot;
          snapshot.set(next);
        }
        if (nextProxyUrl !== lastProxyUrl) {
          lastProxyUrl = nextProxyUrl;
          proxyUrl.set(nextProxyUrl);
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

  const act = (action: string, value = "") => props.api()?.settingsCredentialsAction(action, value);

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current) return <View class="w-full flex-1" />;
        const labels = current.labels;
        return (
          <View testID="settings-credentials-tsx" class="w-full flex-col">
            <Section title={labels.gitCredentials} description={labels.gitCredentialsHint}>
              <SettingRow
                title={labels.credentialHelper}
                description={labels.credentialHelperHint}
                control={<AppText size="secondary" tone="secondary" class="font-mono">{current.credentialHelper}</AppText>}
              />
              <SettingRow
                title={labels.sshForRemotes}
                description={labels.sshForRemotesHint}
                control={(
                  <CheckRow
                    label={labels.sshForRemotes}
                    checked={current.sshForRemotes}
                    onChange={(checked) => act("ssh-for-remotes", String(checked))}
                  />
                )}
              />
            </Section>

            <Section title={labels.sshKeys} description={labels.sshKeysHint}>
              {current.sshKeys.length === 0 ? (
                <View class="py-3"><AppText size="secondary" tone="muted">{labels.sshNoKeys}</AppText></View>
              ) : (
                <View class="w-full flex-col">
                  {current.sshKeys.map((key) => (
                    <SettingRow
                      key={key.publicName}
                      title={key.name}
                      description={`${key.fingerprint} · ${key.pathDisplay}`}
                      control={(
                        <AppButton small onPress={() => act("copy-public-key", key.publicName)}>
                          <AppText size="secondary">{labels.copyPublicKey}</AppText>
                        </AppButton>
                      )}
                    />
                  ))}
                </View>
              )}
            </Section>

            <Section title={labels.tools} description={labels.toolsHint}>
              <SettingRow
                title={labels.externalEditor}
                description={labels.externalEditorHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.externalEditor}
                    class="w-52"
                    items={[
                      { value: "vscode", title: labels.editorVscode },
                      { value: "cursor", title: labels.editorCursor },
                      { value: "zed", title: labels.editorZed },
                      { value: "terminal", title: labels.editorTerminal },
                    ]}
                    value={current.externalEditor}
                    onChange={(event) => act("external-editor", event.value ?? current.externalEditor)}
                  />
                )}
              />
              <SettingRow
                title={labels.diffTool}
                description={labels.diffToolHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.diffTool}
                    class="w-52"
                    items={[
                      { value: "builtin", title: labels.diffBuiltin },
                      { value: "filemerge", title: labels.diffFileMerge },
                      { value: "kaleidoscope", title: labels.diffKaleidoscope },
                    ]}
                    value={current.diffTool}
                    onChange={(event) => act("diff-tool", event.value ?? current.diffTool)}
                  />
                )}
              />
              <SettingRow
                title={labels.mergeTool}
                description={labels.mergeToolHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.mergeTool}
                    class="w-52"
                    items={[
                      { value: "builtin", title: labels.mergeBuiltin },
                      { value: "filemerge", title: labels.mergeFileMerge },
                    ]}
                    value={current.mergeTool}
                    onChange={(event) => act("merge-tool", event.value ?? current.mergeTool)}
                  />
                )}
              />
              <SettingRow
                title={labels.terminal}
                description={labels.terminalHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.terminal}
                    class="w-52"
                    items={[
                      { value: "terminal", title: labels.terminalTerminal },
                      { value: "iterm", title: labels.terminalIterm },
                      { value: "warp", title: labels.terminalWarp },
                    ]}
                    value={current.terminal}
                    onChange={(event) => act("terminal", event.value ?? current.terminal)}
                  />
                )}
              />
              <SettingRow
                title={labels.editorForMessages}
                description={labels.editorForMessagesHint}
                control={(
                  <CheckRow
                    label={labels.editorForMessages}
                    checked={current.editorForMessages}
                    onChange={(checked) => act("editor-for-messages", String(checked))}
                  />
                )}
              />
            </Section>

            <Section title={labels.network}>
              <SettingRow
                title={labels.proxy}
                description={labels.proxyHint}
                control={(
                  <AppSelect
                    accessibilityLabel={labels.proxy}
                    class="w-52"
                    items={[
                      { value: "system", title: labels.proxySystem },
                      { value: "none", title: labels.proxyNone },
                      { value: "manual", title: labels.proxyManual },
                    ]}
                    value={current.proxyMode}
                    onChange={(event) => act("proxy-mode", event.value ?? current.proxyMode)}
                  />
                )}
              />
              {current.proxyMode === "manual" ? (
                <SettingRow
                  title={labels.proxyUrl}
                  control={(
                    <AppField
                      accessibilityLabel={labels.proxyUrl}
                      class="w-72"
                      placeholder="http://proxy.example:8080"
                      value={proxyUrl()}
                      onChange={(event) => proxyUrl.set(event.value)}
                      onBlur={() => act("proxy-url", proxyUrl())}
                      onSubmit={() => act("proxy-url", proxyUrl())}
                    />
                  )}
                />
              ) : null}
              <SettingRow
                title={labels.verifySsl}
                description={labels.verifySslHint}
                control={(
                  <CheckRow
                    label={labels.verifySsl}
                    checked={current.verifySsl}
                    onChange={(checked) => act("verify-ssl", String(checked))}
                  />
                )}
              />
              <SettingRow
                title={labels.systemGitConfig}
                description={labels.systemGitConfigHint}
                control={(
                  <CheckRow
                    label={labels.systemGitConfig}
                    checked={current.systemGitConfig}
                    onChange={(checked) => act("system-git-config", String(checked))}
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
