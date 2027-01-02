import { PaletteField, paletteField, SearchModes, type ChangeMode } from "./SearchModes";
import { searchActions } from "../settings/actionSearch";
import { computed, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Label } from "../ui/Controls";
import { ShortcutCaps } from "../ui/ShortcutCaps";
import { shade, surface } from "../ui/Dialog";
import { listNavigation, pickerEscape } from "../ui/listNavigation";

export interface Choice {
  id: string;
  title: string;
  detail: string;
  shortcut?: string;
  keywords: string;
  disabled?: boolean;
  run: () => void;
}

export function ActionPicker(p: {
  initialQuery?: string;
  changeMode?: ChangeMode;
  ranked?: boolean;
  label: string;
  rows: Choice[];
  close: () => void;
  status?: string;
  hint?: string;
}) {
  const query = signal(p.initialQuery ?? "");
  const hits = computed(() => {
    if (p.ranked) return searchActions(p.rows, query());
    const words = query().toLowerCase().trim().split(" ");
    return p.rows.filter((row) => {
      const text = [row.title, row.keywords, row.detail].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    });
  });
  const composing = pickerEscape(p.close);
  const nav = listNavigation(
    hits,
    (row) => row.id,
    () => undefined,
    composing,
  );
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={p.close} />
      <View
        class="absolute gap-1.5 p-3 shadow-lg"
        style={{ ...surface("popover"), left: "16%", right: "16%", top: 54, height: "60%" }}
      >
        <If when={p.changeMode}>
          {(change) => <SearchModes mode="Commands" change={(mode) => change()(mode, query())} />}
        </If>
        <PaletteField>
          <Input
            autoFocus
            accessibilityLabel={p.label}
            placeholder={t(p.label)}
            style={paletteField()}
            value={query()}
            onChange={(e) => {
              query.set(e.value);
              nav.reset();
            }}
            onCompositionChange={(e) => composing.set(e.composing)}
            onFocus={nav.onFocus}
            onBlur={nav.onBlur}
            onSubmit={() => {
              if (!composing() && !nav.active()?.disabled) nav.active()?.run();
            }}
          />
        </PaletteField>
        <If when={!!p.hint}>
          <Label text={p.hint ?? ""} tone="muted" size="meta" />
        </If>
        <If when={!hits().length}>
          <Label text={p.status || t("No results")} tone="muted" />
        </If>
        <List
          class="flex-1"
          estimatedItemSize={30}
          keyExtractor={(row) => row.id}
          each={hits()}
          ref={(node) => nav.bind(node)}
          onViewableItemsChange={({ viewableItems }) => nav.visible(viewableItems)}
        >
          {(row) => (
            <View
              role="button"
              accessibilityLabel={"Run " + row().title}
              testID={nav.active()?.id === row().id ? "active-search-result" : undefined}
              class="flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
              style={{
                height: 30,
                opacity: row().disabled ? 0.6 : 1,
                backgroundColor: nav.active()?.id === row().id ? colors().selected : undefined,
              }}
              onPress={() => {
                if (!row().disabled) row().run();
              }}
            >
              <Label text={row().title} grow />
              <If when={row().shortcut}>{(binding) => <ShortcutCaps binding={binding()} />}</If>
              <If when={row().detail}>
                <Label text={row().detail} tone="muted" size="meta" />
              </If>
            </View>
          )}
        </List>
      </View>
    </>
  );
}
