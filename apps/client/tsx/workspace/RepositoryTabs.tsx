import { Menu } from "nsh/desktop";
import { PanResponder, Scroll, signal, View, type ScrollRef, type Signal } from "nsh";
import type { AppContentRef } from "app/native";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";
import { AppButton } from "../ui/Button";
import { AppText } from "../ui/Text";
import type { TitlebarSnapshot, TitlebarTab } from "./types";

interface MeasuredTab {
  id: number;
  width: number;
}

interface DragPreview {
  id: number;
  source: number;
  destination: number;
  delta: number;
  width: number;
}

/** Session-backed tabs with the existing reorder and native context-menu behavior. */
export function RepositoryTabs(props: {
  snapshot: () => TitlebarSnapshot;
  api: () => AppContentRef | undefined;
  onActivate: (id: number) => void;
  onMove: (id: number, destination: number) => void;
}) {
  const widths = signal<MeasuredTab[]>([]);
  const drag = signal<DragPreview | null>(null);
  const scrollRef = signal<ScrollRef | undefined>(undefined);
  const viewportWidth = signal(0);
  const scrollOffset = signal(0);

  effect(() => {
    const current = props.snapshot();
    const activeId = current.activeTabId;
    const viewport = viewportWidth();
    const scroll = scrollRef();
    if (activeId === null || viewport <= 0 || !scroll) return;
    const index = current.tabs.findIndex((tab) => tab.id === activeId);
    if (index < 0) return;
    const left = current.tabs.slice(0, index).reduce((sum, tab) => sum + tabWidth(tab.id, widths()) + metrics.repositoryTabGap, 0);
    const right = left + tabWidth(activeId, widths());
    const offset = scrollOffset();
    if (left < offset) scroll.scrollTo({ x: left, animated: false });
    else if (right > offset + viewport) scroll.scrollTo({ x: right - viewport, animated: false });
  });

  return (
    <Scroll
      ref={(ref) => scrollRef.set(ref)}
      horizontal
      scrollbar={false}
      class="h-full min-w-0"
      style={{ flexGrow: 0, flexShrink: 1, minWidth: 0 }}
      contentStyle={{ height: "100%", flexDirection: "row", alignItems: "center", gap: metrics.repositoryTabGap, flexGrow: 0, flexShrink: 0 }}
      onLayout={(event) => viewportWidth.set(event.bounds.size.width)}
      onScroll={(event) => scrollOffset.set(event.offset.x)}
    >
      {props.snapshot().tabs.map((tab, index) => (
        <RepositoryTab
          key={tab.id}
          tab={tab}
          index={index}
          snapshot={props.snapshot}
          api={props.api}
          widths={widths}
          drag={drag}
          onActivate={props.onActivate}
          onMove={props.onMove}
        />
      ))}
    </Scroll>
  );
}

function RepositoryTab(props: {
  tab: TitlebarTab;
  index: number;
  snapshot: () => TitlebarSnapshot;
  api: () => AppContentRef | undefined;
  widths: Signal<MeasuredTab[]>;
  drag: Signal<DragPreview | null>;
  onActivate: (id: number) => void;
  onMove: (id: number, destination: number) => void;
}) {
  const hovered = signal(false);
  let pointerOrigin = 0;
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dx) >= metrics.tabDragThreshold && Math.abs(gesture.dx) >= Math.abs(gesture.dy),
    onPanResponderGrant: (event) => {
      pointerOrigin = event.locationX;
      props.drag.set(null);
    },
    onPanResponderMove: (_event, gesture) => {
      const current = props.snapshot().tabs;
      const order = current.map((tab) => tab.id);
      const source = order.indexOf(props.tab.id);
      if (source < 0) {
        props.drag.set(null);
        return;
      }
      const measured = props.widths();
      const destination = tabDropDestination(source, pointerOrigin, gesture.dx, order, measured);
      props.drag.set({
        id: props.tab.id,
        source,
        destination,
        delta: gesture.dx,
        width: tabWidth(props.tab.id, measured) + metrics.repositoryTabGap,
      });
    },
    onPanResponderRelease: (_event, gesture) => {
      const current = props.snapshot().tabs;
      const order = current.map((tab) => tab.id);
      const source = order.indexOf(props.tab.id);
      const destination = source < 0
        ? source
        : tabDropDestination(source, pointerOrigin, gesture.dx, order, props.widths());
      if (source >= 0 && destination !== source) props.onMove(props.tab.id, destination);
      props.drag.set(null);
    },
    onPanResponderTerminate: () => props.drag.set(null),
  });

  const active = () => props.snapshot().activeTabId === props.tab.id;
  const closeLabel = props.snapshot().labels.closeRepository.replace("%{name}", props.tab.name);
  const currentDrag = () => props.drag();
  const translateX = () => {
    const preview = currentDrag();
    if (!preview) return 0;
    if (preview.id === props.tab.id) return preview.delta;
    if (props.index > preview.source && props.index <= preview.destination) return -preview.width;
    if (props.index < preview.source && props.index >= preview.destination) return preview.width;
    return 0;
  };

  const contextMenu = (event: import("nsh").ContextMenuEvent) => {
    const current = props.snapshot();
    const index = current.tabs.findIndex((tab) => tab.id === props.tab.id);
    if (index < 0) return;
    const count = current.tabs.length;
    const action = (name: string) => props.api()?.titlebarAction(name, props.tab.id, "");
    void Menu.popup([
      { label: current.labels.closeTab, onSelect: () => action("close-tab") },
      { type: "separator" },
      { label: current.labels.copyPath, onSelect: () => action("copy-path") },
      { label: current.labels.reveal, onSelect: () => action("reveal") },
      { type: "separator" },
      { label: current.labels.closeTabsRight, disabled: index + 1 >= count, onSelect: () => action("close-tabs-right") },
      { label: current.labels.closeTabsLeft, disabled: index === 0, onSelect: () => action("close-tabs-left") },
      { type: "separator" },
      { label: current.labels.closeAllTabs, onSelect: () => action("close-all-tabs") },
    ], event.pagePosition);
  };

  return (
    <View
      {...pan.panHandlers}
      role="button"
      accessibilityLabel={props.tab.name}
      accessibilityState={{ selected: active() }}
      class="relative flex-row items-center rounded-md"
      style={{
        flexShrink: 0,
        height: metrics.repositoryTabHeight,
        maxWidth: metrics.repositoryTabMaxWidth,
        minWidth: metrics.repositoryTabMinWidth,
        paddingLeft: metrics.repositoryTabPaddingLeft,
        paddingRight: metrics.repositoryTabPaddingRight,
        gap: metrics.repositoryTabItemGap,
        borderWidth: 1,
        borderRadius: metrics.repositoryTabRadius,
        borderColor: active() ? color("line-strong") : "transparent",
        backgroundColor: active() ? color("content") : "transparent",
        transform: [{ translateX: translateX() }],
        zIndex: currentDrag()?.id === props.tab.id ? 2 : 0,
      }}
      hoverStyle={{ backgroundColor: color("hover") }}
      onLayout={(event) => {
        const measured = props.widths();
        const width = event.bounds.size.width;
        const existing = measured.find((item) => item.id === props.tab.id);
        if (existing && Math.abs(existing.width - width) < 0.5) return;
        props.widths.set(existing
          ? measured.map((item) => item.id === props.tab.id ? { id: props.tab.id, width } : item)
          : [...measured, { id: props.tab.id, width }]);
      }}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => props.onActivate(props.tab.id)}
      onContextMenu={contextMenu}
    >
      <View
        class="rounded-full"
        style={{ width: metrics.repositoryTabDotSize, height: metrics.repositoryTabDotSize, flexShrink: 0, backgroundColor: color("ok"), opacity: active() ? 1 : 0 }}
      />
      <AppText size="secondary" tone={active() ? "primary" : "secondary"} numberOfLines={1} class="flex-1 min-w-0">
        {props.tab.name}
      </AppText>
      <AppButton
        tone="ghost"
        small
        accessibilityLabel={closeLabel}
        style={{
          width: metrics.repositoryTabCloseSize,
          height: metrics.repositoryTabCloseSize,
          paddingHorizontal: 0,
          opacity: hovered() ? 1 : active() ? 0.35 : 0.55,
        }}
        hoverStyle={{ backgroundColor: color("line-soft"), opacity: 1 }}
        onPress={() => props.api()?.titlebarAction("close-tab", props.tab.id, "")}
      >
        <AppText size="secondary" tone="muted">×</AppText>
      </AppButton>
    </View>
  );
}

function tabWidth(id: number, measured: MeasuredTab[]) {
  return measured.find((item) => item.id === id)?.width ?? metrics.repositoryTabEstimatedWidth;
}

function tabDropDestination(
  source: number,
  origin: number,
  delta: number,
  order: number[],
  measured: MeasuredTab[],
) {
  const width = (position: number) => tabWidth(order[position] ?? -1, measured);
  let destination = source;
  if (delta > 0) {
    for (let target = source + 1; target < order.length; target += 1) {
      const threshold = width(source) - origin
        + Array.from({ length: Math.max(0, target - source - 1) }, (_, offset) => width(source + 1 + offset)).reduce((sum, value) => sum + value, 0)
        + width(target) / 2;
      if (delta > threshold) destination = target;
    }
  } else if (delta < 0) {
    for (let target = source - 1; target >= 0; target -= 1) {
      let between = 0;
      for (let index = target + 1; index < source; index += 1) between += width(index);
      const threshold = -(origin + between + width(target) / 2);
      if (delta < threshold) destination = target;
    }
  }
  return destination;
}
