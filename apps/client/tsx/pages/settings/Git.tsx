import { cleanup, effect, Scroll, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppCard } from "../../ui/Feedback";
import { CheckRow } from "../../ui/CheckRow";
import { AppField } from "../../ui/Field";
import { Section } from "../../ui/Section";
import { SettingRow } from "../../ui/SettingRow";
import { AppText } from "../../ui/Text";

interface ScanFolder {
  path: string;
  displayPath: string;
  countLabel: string;
}

interface ScanRepository {
  path: string;
  displayPath: string;
  name: string;
  selected: boolean;
}

interface GitSnapshot {
  labels: Record<string, string>;
  useSystemGit: boolean;
  gitPath: string;
  execPath: string;
  versionStatus: string;
  hookRuntimeChecked: boolean;
  nodeVersion: string | null;
  npmVersion: string | null;
  npxVersion: string | null;
  scanFolders: ScanFolder[];
  scanFound: ScanRepository[];
  scanFoundLabel: string;
  searchableLabel: string;
  lastScan: string;
}

/** Git executable and repository discovery controls inside the native Settings window. */
export function SettingsGit(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<GitSnapshot | undefined>(undefined);
  const gitPath = signal("");
  let lastStableSnapshot = "";
  let lastGitPath: string | undefined;

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.settingsGitSnapshot()) as GitSnapshot;
        if (!active) return;
        const { gitPath: nextPath, ...stable } = next;
        const stableSnapshot = JSON.stringify(stable);
        if (stableSnapshot !== lastStableSnapshot) {
          lastStableSnapshot = stableSnapshot;
          snapshot.set(next);
        }
        if (nextPath !== lastGitPath) {
          lastGitPath = nextPath;
          gitPath.set(nextPath);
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

  const act = (action: string, value = "") => props.api()?.settingsGitAction(action, value);

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current) return <View class="w-full flex-1" />;
        const labels = current.labels;
        const allSelected = current.scanFound.length > 0 && current.scanFound.every((repo) => repo.selected);
        const foldersEmpty = current.scanFolders.length === 0;
        const reposEmpty = current.scanFound.length === 0;
        const hookRuntimeAvailable = current.nodeVersion !== null
          && current.npmVersion !== null
          && current.npxVersion !== null;
        const hookRuntimeStatus = current.hookRuntimeChecked
          ? [
              `${labels.nodeTool} ${current.nodeVersion ?? labels.runtimeNotAvailable}`,
              `${labels.npmTool} ${current.npmVersion ?? labels.runtimeNotAvailable}`,
              `${labels.npxTool} ${current.npxVersion ?? labels.runtimeNotAvailable}`,
            ].join(" · ")
          : labels.runtimeNotChecked;
        const hookRuntimeTone = !current.hookRuntimeChecked
          ? "muted"
          : hookRuntimeAvailable
            ? "success"
            : "warning";

        return (
          <View testID="settings-git-tsx" class="w-full flex-col">
            <Section title={labels.executable} description={labels.executableHint}>
              <SettingRow
                title={labels.gitExecutable}
                description={labels.gitExecutableHint}
                control={(
                  <View class="flex-col items-end gap-1">
                    <View class="flex-row items-center gap-2">
                      <AppField
                        accessibilityLabel={labels.gitExecutable}
                        class="w-60"
                        disabled={current.useSystemGit}
                        value={current.useSystemGit ? current.execPath : gitPath()}
                        placeholder={labels.gitPathPlaceholder}
                        onChange={(event) => gitPath.set(event.value)}
                        onBlur={() => act("git-path", gitPath())}
                        onSubmit={() => act("git-path", gitPath())}
                      />
                      <AppButton
                        small
                        disabled={current.useSystemGit}
                        onPress={() => act("choose-git")}
                      >
                        <AppText size="secondary">{labels.choose}</AppText>
                      </AppButton>
                      <AppButton small onPress={() => act("detect-git")}>
                        <AppText size="secondary">{labels.detect}</AppText>
                      </AppButton>
                    </View>
                    <AppText size="meta" tone="muted">{current.versionStatus}</AppText>
                  </View>
                )}
              />
              <SettingRow
                title={labels.useSystemGit}
                description={labels.useSystemGitHint}
                control={(
                  <CheckRow
                    label={labels.useSystemGit}
                    checked={current.useSystemGit}
                    onChange={(checked) => act("use-system-git", String(checked))}
                  />
                )}
              />
              <SettingRow
                title={labels.hookRuntime}
                description={labels.hookRuntimeHint}
                control={(
                  <View class="flex-col items-end gap-1">
                    <AppButton small onPress={() => act("detect-hook-runtime")}>
                      <AppText size="secondary">{labels.detect}</AppText>
                    </AppButton>
                    <AppText size="meta" tone={hookRuntimeTone}>{hookRuntimeStatus}</AppText>
                  </View>
                )}
              />
            </Section>

            <Section title={labels.discovery} description={labels.discoveryHint}>
              <AppCard>
                <View class="w-full flex-col gap-2">
                  <View class="w-full flex-row items-center gap-2">
                    <AppText class="flex-1 font-semibold">{labels.scanFolders}</AppText>
                    <AppText size="meta" tone="muted">{current.scanFolders.length}</AppText>
                  </View>
                  {foldersEmpty ? (
                    <AppText size="secondary" tone="muted">{labels.scanFoldersEmpty}</AppText>
                  ) : (
                    <View class="w-full flex-col">
                      {current.scanFolders.map((folder) => (
                        <View key={folder.path} class="w-full flex-row items-center gap-2 py-1">
                          <AppText class="min-w-0 flex-1">{folder.displayPath}</AppText>
                          <AppText size="meta" tone="muted">{folder.countLabel}</AppText>
                          <AppButton
                            small
                            tone="ghost"
                            accessibilityLabel={`${labels.removeFolder} ${folder.displayPath}`}
                            onPress={() => act("remove-scan-folder", folder.path)}
                          >
                            <AppText size="secondary">×</AppText>
                          </AppButton>
                        </View>
                      ))}
                    </View>
                  )}
                  <View class="w-full flex-row items-center gap-2">
                    <AppButton small onPress={() => act("add-scan-folder")}>
                      <AppText size="secondary">{labels.addFolder}</AppText>
                    </AppButton>
                    <AppButton small disabled={foldersEmpty} onPress={() => act("scan-now")}>
                      <AppText size="secondary">{labels.scanNow}</AppText>
                    </AppButton>
                    <View class="flex-1" />
                    <AppText size="meta" tone="muted">{current.lastScan}</AppText>
                  </View>
                </View>
              </AppCard>

              <AppCard>
                <View class="w-full flex-col gap-2">
                  <View class="w-full flex-row items-center gap-2">
                    <AppText class="flex-1 font-semibold">{current.scanFoundLabel}</AppText>
                    <AppText size="meta" tone="muted">{current.searchableLabel}</AppText>
                  </View>
                  {reposEmpty ? (
                    <AppText size="secondary" tone="muted">{labels.scanEmpty}</AppText>
                  ) : (
                    <View class="w-full" style={{ height: 220 }}>
                      <Scroll class="w-full h-full">
                        <View class="w-full flex-col">
                          {current.scanFound.map((repo) => (
                            <View key={repo.path} class="w-full flex-row items-center gap-3 py-1">
                              <CheckRow
                                label={repo.name}
                                checked={repo.selected}
                                onChange={() => act("toggle-found", repo.path)}
                              />
                              <AppText size="meta" tone="muted" class="min-w-0 flex-1">
                                {repo.displayPath}
                              </AppText>
                            </View>
                          ))}
                        </View>
                      </Scroll>
                    </View>
                  )}
                  <View class="w-full flex-row items-center">
                    <AppButton
                      small
                      tone="ghost"
                      disabled={reposEmpty}
                      onPress={() => act("select-all-found", String(!allSelected))}
                    >
                      <AppText size="secondary">{allSelected ? labels.deselectAll : labels.selectAll}</AppText>
                    </AppButton>
                  </View>
                </View>
              </AppCard>
            </Section>
          </View>
        );
      }}
    </Each>
  );
}
