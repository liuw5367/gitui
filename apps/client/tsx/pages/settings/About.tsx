import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { BrandMark } from "app/native";
import { AppButton } from "../../ui/Button";
import { Section } from "../../ui/Section";
import { SettingRow } from "../../ui/SettingRow";
import { AppText } from "../../ui/Text";

interface AboutLink {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  mono: boolean;
}

interface AboutSnapshot {
  labels: Record<string, string>;
  productName: string;
  versionLine: string;
  links: AboutLink[];
}

/** Static app information and known project links inside the native Settings window. */
export function SettingsAbout(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<AboutSnapshot | undefined>(undefined);
  let lastStableSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const next = JSON.parse(await api.settingsAboutSnapshot()) as AboutSnapshot;
        if (!active) return;
        const nextSnapshot = JSON.stringify(next);
        if (nextSnapshot !== lastStableSnapshot) {
          lastStableSnapshot = nextSnapshot;
          snapshot.set(next);
        }
      } catch {
        // Ignore a snapshot request that races with closing the Settings window.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 1000);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <Each of={[snapshot()]}>
      {() => {
        const current = snapshot();
        if (!current) return <View class="w-full flex-1" />;
        const labels = current.labels;
        return (
          <View testID="settings-about-tsx" class="w-full flex-col">
            <View class="w-full mt-4 flex-row items-center gap-3">
              <BrandMark size={36} />
              <View class="flex-col">
                <AppText size="body" class="font-bold">{current.productName}</AppText>
                <AppText size="secondary" tone="muted">{current.versionLine}</AppText>
              </View>
            </View>

            <Section title={labels.links}>
              {current.links.map((link) => (
                <SettingRow
                  title={link.title}
                  description={link.description}
                  control={(
                    <AppButton small tone="ghost" onPress={() => props.api()?.settingsAboutAction(link.id)}>
                      <AppText size="secondary" tone="muted">{link.actionLabel}</AppText>
                    </AppButton>
                  )}
                />
              ))}
            </Section>

            <Section title={labels.credits}>
              <SettingRow
                title={labels.builtWith}
                description={labels.builtWithHint}
                control={<AppText size="secondary" tone="muted">{labels.copyright}</AppText>}
              />
            </Section>
          </View>
        );
      }}
    </Each>
  );
}
