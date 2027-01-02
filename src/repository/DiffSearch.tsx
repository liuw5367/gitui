import type { InputRef } from "nsh/types";
import { computed, signal, View, effect, keymap, cleanup } from "nsh";
import { Input, type DiffHunk } from "nsh/base";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Button, FilterField, Label, searchStyle } from "../ui/Controls";
import { matchingChanges } from "../ui/diff/search";
import type { navigation } from "../ui/diff/navigation";

export function diffSearch(
  patch: () => string | undefined,
  hunks: () => DiffHunk[],
  nav: ReturnType<typeof navigation>,
  active: () => boolean,
) {
  const searchOpen = signal(false);
  const query = signal("");
  const composing = signal(false);
  let input: InputRef | undefined;
  function open() {
    if (searchOpen()) {
      input?.focus();
      input?.selectAll();
    } else searchOpen.set(true);
  }
  function close() {
    searchOpen.set(false);
    query.set("");
  }
  effect(() => {
    if (!active() || !patch()) return;
    const off = keymap.bind("mod+f", open);
    const escape =
      searchOpen() && !composing()
        ? keymap.bind("escape", close, { when: "always", overFocused: true })
        : undefined;
    return () => {
      off();
      escape?.();
    };
  });
  const results = computed(() => matchingChanges(patch() ?? "", query(), hunks()));
  function findChange(direction: number) {
    const ids = results();
    if (!ids.length) return;
    const from = nav.current() ?? -1;
    const target =
      direction > 0
        ? (ids.find((id) => id > from) ?? ids[0])
        : (ids.findLast((id) => id < from) ?? ids.at(-1)!);
    nav.go(target);
  }
  function SearchBar() {
    cleanup(() => {
      input = undefined;
    });
    return (
      <View
        class="flex-row items-center gap-1 px-3 py-1"
        style={{
          backgroundColor: colors().toolbar,
          borderBottomWidth: 1,
          borderBottomColor: colors().line,
        }}
      >
        <FilterField>
          <Input
            onCompositionChange={(e) => composing.set(e.composing)}
            ref={(node) => {
              input = node;
            }}
            autoFocus
            class="flex-1"
            style={searchStyle()}
            value={query()}
            accessibilityLabel="Find in Changes"
            placeholder={t("Find in Changes")}
            onChange={(e) => query.set(e.value)}
            onSubmit={() => findChange(1)}
          />
        </FilterField>
        <Label
          text={String(results().length) + " · " + t("Matching change blocks")}
          size="meta"
          tone="muted"
        />
        <Button
          compact
          icon="ArrowUp"
          label="Previous matching change"
          disabled={!results().length}
          action={() => findChange(-1)}
        />
        <Button
          compact
          icon="ArrowDown"
          label="Next matching change"
          disabled={!results().length}
          action={() => findChange(1)}
        />
        <Button compact icon="X" label="Close diff search" action={close} />
      </View>
    );
  }
  return { searchOpen, SearchBar, open };
}
