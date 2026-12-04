import { cleanup, effect, Overlay, Scroll, signal, View, type ScrollRef } from "nsh";
import { Input, type InputRef } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { metrics } from "../../design/metrics";
import { color } from "../../design/colors";

// Command palette board 20 dimensions, with row and group sizes matching the native view.
const PALETTE_WIDTH = 620;
const PALETTE_HEIGHT = 512;
const PALETTE_HEADER_HEIGHT = 50;
const PALETTE_FOOTER_HEIGHT = 30;
const ROW_HEIGHT = 44;
const GROUP_HEIGHT = 23;

interface PaletteRow {
  index: number;
  group: string;
  kind: "repo" | "command";
  id?: string;
  label: string;
  hint: string;
  icon: string;
  shortcut?: string;
  open?: boolean;
}

interface PaletteSnapshot {
  open: boolean;
  query: string;
  selected: number;
  rows: PaletteRow[];
  labels: Record<string, string>;
}

/** TSX owner of the native command and repository search palette. */
export function CommandPalette(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<PaletteSnapshot | undefined>(undefined);
  const query = signal("");
  const scrollRef = signal<ScrollRef | undefined>(undefined);
  const inputRef = signal<InputRef | undefined>(undefined);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    let initialized = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.searchPaletteSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as PaletteSnapshot;
        snapshot.set(next);
        if (!initialized) {
          initialized = true;
          query.set(next.query);
          inputRef()?.focus();
        }
        const selected = next.rows[Math.min(next.selected, next.rows.length - 1)];
        if (selected) {
          const offset = next.rows.slice(0, selected.index).reduce((height, row, index, rows) => {
            const beginsGroup = index === 0 || rows[index - 1]?.group !== row.group;
            return height + ROW_HEIGHT + (beginsGroup ? GROUP_HEIGHT : 0);
          }, 0);
          scrollRef()?.scrollTo({ y: Math.max(0, offset - 100), animated: false });
        }
      } catch {
        // The active repository can close while the native snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 180);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const act = (action: string, index = -1, value = "") => {
    props.api()?.searchPaletteAction(action, index, value);
  };

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    if (!current?.open) return <View />;

    let previousGroup = "";
    const rows = current.rows.map((row) => {
      const showGroup = row.group !== previousGroup;
      previousGroup = row.group;
      return (
        <View key={row.kind === "repo" ? `repo:${row.hint}` : `command:${row.id}`} class="w-full flex-col">
          {showGroup ? <View style={{ height: GROUP_HEIGHT }} class="justify-center px-2"><AppText size="meta" tone="muted" class="uppercase font-semibold">{current.labels[row.group] ?? row.group}</AppText></View> : null}
          <AppButton
            tone="ghost"
            class="w-full flex-row items-center justify-start gap-2 px-2"
            style={[{ height: ROW_HEIGHT, backgroundColor: row.index === current.selected ? color("sel") : "transparent", borderColor: "transparent" }]}
            accessibilityLabel={`${row.label}${row.hint ? `, ${row.hint}` : ""}`}
            selected={row.index === current.selected}
            onPress={() => act("activate", row.index)}
          >
            <View class="w-7 h-7 shrink-0 items-center justify-center rounded-md border" style={{ backgroundColor: row.index === current.selected ? color("panel") : color("panel2"), borderColor: color("line") }}>
              <AppIcon name={row.icon} size={14} tone={row.index === current.selected ? "accent" : "muted"} />
            </View>
            <View class="min-w-0 flex-1 flex-col items-start">
              <AppText class="w-full" numberOfLines={1} textOverflow="ellipsis">{row.label}</AppText>
              <AppText size="meta" tone="muted" class="w-full" numberOfLines={1} textOverflow="ellipsis">{row.hint}</AppText>
            </View>
            {row.kind === "command" && row.shortcut ? <AppText size="meta" tone="muted">{row.shortcut}</AppText> : null}
            {row.index === current.selected ? <AppText size="meta" tone="accent">↵</AppText> : null}
          </AppButton>
        </View>
      );
    });

    return (
      <Overlay class="z-50 flex-1 items-center justify-center" style={{ backgroundColor: color("overlay") }} onCancel={() => act("close")}>
        <View testID="command-palette-tsx" class="flex-col overflow-hidden rounded-xl border shadow-lg" style={{ width: PALETTE_WIDTH, height: PALETTE_HEIGHT, backgroundColor: color("popover"), borderColor: color("line-strong") }}>
          <View class="w-full shrink-0 flex-row items-center gap-2 border-b px-3" style={{ height: PALETTE_HEADER_HEIGHT, borderColor: color("line") }}>
            <AppIcon name="search" size={16} tone="muted" />
            <Input
              ref={(ref) => inputRef.set(ref)}
              autoFocus
              accessibilityLabel={current.labels["palette.placeholder"]}
              placeholder={current.labels["palette.placeholder"]}
              value={query()}
              class="h-full min-w-0 flex-1 border-0 bg-transparent px-0 py-0"
              style={{ fontSize: metrics.bodyFont, color: color("text"), backgroundColor: "transparent", borderColor: "transparent" }}
              onChange={(event) => {
                query.set(event.value);
                scrollRef()?.scrollTo({ y: 0, animated: false });
                act("query", -1, event.value);
              }}
            />
            <AppText size="meta" tone="muted">esc</AppText>
          </View>
          {current.rows.length === 0
            ? <View class="min-h-0 flex-1 flex-col items-center justify-center gap-2">
              <View class="w-10 h-10 items-center justify-center rounded-xl" style={{ backgroundColor: color("panel2") }}><AppIcon name="search" size={20} tone="muted" /></View>
              <AppText size="secondary" tone="secondary">{current.labels["palette.empty"]}</AppText>
              <AppText size="meta" tone="muted">{current.labels["palette.emptyHint"]}</AppText>
            </View>
            : <Scroll ref={(ref) => scrollRef.set(ref)} class="min-h-0 flex-1" contentClass="w-full flex-col px-2 py-1">{rows}</Scroll>}
          <View class="w-full shrink-0 flex-row items-center gap-2 border-t px-3" style={{ height: PALETTE_FOOTER_HEIGHT, borderColor: color("line") }}>
            <AppText size="meta" tone="muted">↑↓ {current.labels["palette.navigate"]}</AppText>
            <AppText size="meta" tone="muted">↵ {current.labels["palette.openSelected"]}</AppText>
            <AppText size="meta" tone="muted">esc {current.labels["palette.close"]}</AppText>
          </View>
        </View>
      </Overlay>
    );
  }}</Each>;
}
