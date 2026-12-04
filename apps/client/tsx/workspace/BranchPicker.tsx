import { effect, Overlay, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import type { ViewRef } from "nsh";
import type { AppContentRef } from "app/native";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";
import { AppButton } from "../ui/Button";
import { AppIcon } from "../ui/Icon";
import { AppText } from "../ui/Text";
import type { BranchChoice, BranchGroup, TitlebarSnapshot } from "./types";

/** Localized branch picker; checkout and tracking form behavior stays in Rust. */
export function BranchPicker(props: {
  snapshot: () => TitlebarSnapshot;
  api: () => AppContentRef | undefined;
}) {
  const open = signal(false);
  const query = signal("");
  const openedTabId = signal<number | null>(null);
  const triggerRef = signal<ViewRef | undefined>(undefined);

  effect(() => {
    const current = props.snapshot();
    if (open() && openedTabId() !== current.activeTabId) {
      open.set(false);
      triggerRef()?.focus();
    }
  });

  const show = () => {
    const current = props.snapshot();
    if (current.activeTabId === null) return;
    if (open()) {
      open.set(false);
      return;
    }
    openedTabId.set(current.activeTabId);
    query.set("");
    open.set(true);
  };
  const anchor = triggerRef();
  const snapshot = props.snapshot();
  const activeTab = snapshot.tabs.find((tab) => tab.id === snapshot.activeTabId);

  return (
    <View class="relative" style={{ flexShrink: 0 }}>
      <AppButton
        ref={(ref) => triggerRef.set(ref)}
        tone="ghost"
        disabled={snapshot.activeTabId === null}
        accessibilityLabel={snapshot.branchButtonLabel}
        class="max-w-full flex-row items-center gap-2 rounded-md"
        style={{
          height: metrics.branchButtonHeight,
          maxWidth: metrics.branchPickerWidth,
          paddingHorizontal: metrics.branchButtonPadding,
          justifyContent: "flex-start",
          backgroundColor: open() ? color("hover") : "transparent",
        }}
        hoverStyle={{ backgroundColor: color("hover") }}
        activeStyle={{ backgroundColor: color("line-soft") }}
        onPress={show}
      >
        <View class="flex-row items-center gap-2 min-w-0">
          <View
            class="rounded-full"
            style={{ width: metrics.branchDotSize, height: metrics.branchDotSize, flexShrink: 0, backgroundColor: color("ok") }}
          />
          <AppText size="secondary" tone="muted" numberOfLines={1} class="flex-1 min-w-0">
            {snapshot.branchName}
          </AppText>
          {activeTab && activeTab.ahead > 0 ? <AppText size="secondary" tone="muted">↑{activeTab.ahead}</AppText> : null}
          {activeTab && activeTab.behind > 0 ? <AppText size="secondary" tone="muted">↓{activeTab.behind}</AppText> : null}
          <AppIcon name="chev-down" size={metrics.branchChevronSize} tone="muted" />
        </View>
      </AppButton>

      {open() && anchor ? (
        <Overlay
          anchor={anchor}
          placement="bottom"
          align="end"
          offset={metrics.branchPickerOffset}
          margin={metrics.gap}
          onPressOutside={() => open.set(false)}
          onCancel={() => {
            open.set(false);
            triggerRef()?.focus();
          }}
        >
          <PickerPanel
            snapshot={props.snapshot()}
            query={query()}
            onQuery={query.set}
            onChoose={(choice) => {
              const tabId = openedTabId();
              const api = props.api();
              if (tabId === null || !api) return;
              open.set(false);
              if (choice.remote) {
                api.titlebarTrackRemote(tabId, choice.name, `${choice.remote}/${choice.name}`);
              } else {
                api.titlebarAction("checkout-branch", tabId, choice.name);
              }
            }}
            onHistory={(choice) => {
              const tabId = openedTabId();
              if (tabId === null) return;
              open.set(false);
              props.api()?.titlebarAction("show-reference-history", tabId, choice.reference);
            }}
          />
        </Overlay>
      ) : null}
    </View>
  );
}

function PickerPanel(props: {
  snapshot: TitlebarSnapshot;
  query: string;
  onQuery: (value: string) => void;
  onChoose: (choice: BranchChoice) => void;
  onHistory: (choice: BranchChoice) => void;
}) {
  const normalizedQuery = props.query.trim().toLocaleLowerCase();
  const groups = filterGroups(props.snapshot.branchGroups, normalizedQuery);

  return (
    <View
      class="flex-col gap-2 rounded-xl border py-2 shadow-lg"
      style={{
        width: metrics.branchPickerWidth,
        borderColor: color("line-strong"),
        backgroundColor: color("popover"),
      }}
    >
      <View class="px-2">
        <Input
          autoFocus
          value={props.query}
          placeholder={props.snapshot.labels.branchSearch}
          class="rounded-md border px-2"
          style={{
            height: metrics.fieldHeight,
            fontSize: metrics.bodyFont,
            backgroundColor: color("field"),
            borderColor: color("field-border"),
            color: color("text"),
          }}
          onChange={(event) => props.onQuery(event.value)}
        />
      </View>
      <Scroll
        class="w-full"
        style={{ height: metrics.branchPickerListHeight }}
        contentStyle={{ paddingHorizontal: metrics.gapSm, flexDirection: "column", gap: metrics.gapXs }}
      >
        {groups.length === 0 ? (
          <View class="px-2 py-2">
            <AppText size="secondary" tone="muted">{props.snapshot.labels.branchNoMatches}</AppText>
          </View>
        ) : (
          groups.map((group) => (
            <BranchSection
              key={`${group.kind}:${group.name}`}
              group={group}
              snapshot={props.snapshot}
              onChoose={props.onChoose}
              onHistory={props.onHistory}
            />
          ))
        )}
      </Scroll>
    </View>
  );
}

function BranchSection(props: {
  group: BranchGroup;
  snapshot: TitlebarSnapshot;
  onChoose: (choice: BranchChoice) => void;
  onHistory: (choice: BranchChoice) => void;
}) {
  return (
    <View class="flex-col gap-1">
      {props.group.kind === "local" ? (
        <View class="px-2 pt-1"><AppText size="secondary" tone="muted" class="font-semibold">{props.snapshot.labels.localBranches}</AppText></View>
      ) : (
        <>
          <View class="px-2 pt-1"><AppText size="secondary" tone="muted" class="font-semibold">{props.snapshot.labels.remoteBranches}</AppText></View>
          <View class="px-2"><AppText size="secondary" tone="muted" class="font-medium">{props.group.name}</AppText></View>
        </>
      )}
      {props.group.choices.map((choice) => (
        <View key={choice.reference} class="flex-row items-center gap-1">
          <AppButton
            tone="ghost"
            disabled={choice.current}
            accessibilityLabel={choice.label}
            class="flex-1 flex-row items-center rounded-md"
            style={{
              height: metrics.branchRowHeight,
              minWidth: 0,
              paddingHorizontal: metrics.gapSm,
              justifyContent: "flex-start",
              backgroundColor: choice.current ? color("sel") : "transparent",
            }}
            hoverStyle={{ backgroundColor: color("hover") }}
            onPress={() => props.onChoose(choice)}
          >
            <View class="flex-1 flex-row items-center gap-2 min-w-0">
              {choice.current ? <AppIcon name="check" size={metrics.branchChevronSize} tone="accent" /> : null}
              <AppText size="secondary" numberOfLines={1} class="flex-1 min-w-0">{choice.label}</AppText>
              {choice.current ? <AppText size="secondary" tone="accent">{props.snapshot.labels.currentBranch}</AppText> : null}
            </View>
          </AppButton>
          <AppButton
            tone="ghost"
            small
            accessibilityLabel={props.snapshot.labels.showInHistory.replace("%{name}", choice.label)}
            tooltip={props.snapshot.labels.showInHistory.replace("%{name}", choice.label)}
            style={{ width: metrics.branchHistoryButtonSize, height: metrics.branchHistoryButtonSize, paddingHorizontal: 0 }}
            onPress={() => props.onHistory(choice)}
          >
            <AppIcon name="clock" size={metrics.branchChevronSize} tone="secondary" />
          </AppButton>
        </View>
      ))}
    </View>
  );
}

function filterGroups(groups: BranchGroup[], query: string): BranchGroup[] {
  if (!query) return groups;
  return groups
    .map((group) => ({
      ...group,
      choices: group.choices.filter((choice) => {
        const fullName = choice.label.toLocaleLowerCase();
        const leafName = choice.name.split("/").at(-1)?.toLocaleLowerCase() ?? choice.name;
        return fullName.includes(query) || leafName.includes(query);
      }),
    }))
    .filter((group) => group.choices.length > 0);
}
