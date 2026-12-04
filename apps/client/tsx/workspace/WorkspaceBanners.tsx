import { cleanup, effect, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";
import { AppButton } from "../ui/Button";
import { AppIcon } from "../ui/Icon";
import { AppText } from "../ui/Text";
import type { WorkspaceChromeSnapshot, WorkspaceBanner } from "./types";

/** Repository and ongoing-operation banners; Rust owns state and command behavior. */
export function WorkspaceBanners(props: { api: () => AppContentRef | undefined }) {
  const state = signal<WorkspaceChromeSnapshot | undefined>(undefined);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.workspaceChromeSnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        state.set(JSON.parse(raw) as WorkspaceChromeSnapshot);
      } catch {
        // A chrome snapshot can finish after its host window begins closing.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 200);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <Each of={[state()]}>
      {() => {
        const current = state();
        if (!current) {
          return <View class="w-full" style={{ height: metrics.repositoryBannerHeight + metrics.operationBannerHeight }} />;
        }
        return (
          <View class="w-full flex-col overflow-hidden">
            <StateBanner
              banner={current.stateBanner}
              api={() => props.api()}
            />
            <OperationStateBanner
              banner={current.operationBanner}
              api={() => props.api()}
            />
          </View>
        );
      }}
    </Each>
  );
}

function StateBanner(props: {
  banner: WorkspaceBanner | null;
  api: () => AppContentRef | undefined;
}) {
  const banner = props.banner;
  return (
    <View
      class="w-full flex-row items-center overflow-hidden"
      style={{
        height: banner ? metrics.repositoryBannerHeight : 0,
        paddingHorizontal: banner ? metrics.bannerPaddingHorizontal : 0,
        gap: metrics.bannerGap,
        borderBottomWidth: banner ? metrics.bannerBorderWidth : 0,
        borderBottomColor: color("line"),
        backgroundColor: banner?.tone === "highlight" ? color("accent-soft") : color("panel2"),
      }}
    >
      {banner ? (
        <>
          <AppIcon name={banner.icon} size={metrics.bannerIconSize} tone={banner.tone === "highlight" ? "accent" : "secondary"} />
          <AppText size="secondary" tone={banner.tone === "highlight" ? "accent" : "primary"} numberOfLines={1} class="flex-1 min-w-0">
            {banner.message}
          </AppText>
          <View class="flex-row items-center" style={{ flexShrink: 0, gap: metrics.bannerActionGap }}>
            {banner.actions.map((action) => (
              <AppButton
                key={action.id}
                small
                accessibilityLabel={action.label}
                onPress={() => props.api()?.workspaceAction(action.id, banner.tabId, action.value)}
              >
                <AppText size="secondary">{action.label}</AppText>
              </AppButton>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

function OperationStateBanner(props: {
  banner: WorkspaceChromeSnapshot["operationBanner"];
  api: () => AppContentRef | undefined;
}) {
  const banner = props.banner;
  return (
    <View
      class="w-full flex-row items-center overflow-hidden"
      style={{
        height: banner ? metrics.operationBannerHeight : 0,
        paddingHorizontal: banner ? metrics.bannerPaddingHorizontal : 0,
        gap: metrics.bannerGap,
        backgroundColor: color("tag-bg"),
      }}
    >
      {banner ? (
        <>
          <AppIcon name="info" size={metrics.bannerIconSize} tone="primary" />
          <AppText size="secondary" class="flex-1 min-w-0" numberOfLines={1}>{banner.message}</AppText>
          <View class="flex-row items-center" style={{ flexShrink: 0, gap: metrics.bannerActionGap }}>
            <AppButton
              small
              tone={banner.conflicts > 0 ? "secondary" : "primary"}
              accessibilityLabel={banner.conflicts > 0 ? banner.resolveLabel : banner.continueLabel}
              disabled={banner.conflicts === 0 && banner.hasPendingDrafts}
              onPress={() => props.api()?.workspaceAction(
                banner.conflicts > 0 ? "resolve-conflicts" : "continue-operation",
                banner.tabId,
                "",
              )}
            >
              <AppText size="secondary" tone={banner.conflicts > 0 ? "primary" : "inverse"}>
                {banner.conflicts > 0 ? banner.resolveLabel : banner.continueLabel}
              </AppText>
            </AppButton>
            <AppButton
              small
              accessibilityLabel={banner.abortLabel}
              onPress={() => props.api()?.workspaceAction("abort-operation", banner.tabId, "")}
            >
              <AppText size="secondary">{banner.abortLabel}</AppText>
            </AppButton>
          </View>
        </>
      ) : null}
    </View>
  );
}
