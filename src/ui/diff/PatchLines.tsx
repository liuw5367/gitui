import { List, signal, Text, View } from "nsh";
import { colors, type } from "../../design/theme";
import { monoFamily } from "../../platform";
import { Checkbox } from "nsh-ui";
import { selectionState } from "../Check";
import { Hint, Label } from "../Controls";
import { changed, parsePatch } from "../../git/partial";

export function patchLines(patch: string) {
  const checked = signal(new Set<number>());
  const items: {
    key: string;
    label: string;
    numbers?: { before?: number; after?: number };
    ids: number[];
    title: boolean;
    added?: boolean;
  }[] = [];
  let error = "";
  try {
    for (const [i, block] of parsePatch(patch).blocks.entries()) {
      items.push({
        key: "Block " + (i + 1),
        label: block.header,
        ids: block.lines.filter(changed).map((l) => l.id),
        title: true,
      });
      for (const line of block.lines)
        items.push({
          key: "Line " + line.id,
          numbers: { before: line.before, after: line.after },
          label: line.raw,
          title: false,
          added: line.raw[0] === "+",
          ids: changed(line) ? [line.id] : [],
        });
    }
  } catch (e) {
    error = String(e);
  }
  const digits = items.reduce(
    (max, item) =>
      Math.max(
        max,
        String(item.numbers?.before ?? "").length,
        String(item.numbers?.after ?? "").length,
      ),
    3,
  );
  function toggle(ids: number[]) {
    const next = new Set(checked());
    const remove = ids.every((id) => next.has(id));
    for (const id of ids)
      if (remove) next.delete(id);
      else next.add(id);
    checked.set(next);
  }
  function mark(ids: number[]) {
    const n = ids.filter((id) => checked().has(id)).length;
    return selectionState(n, ids.length);
  }
  function Lines(p: { onChange?: () => void; wrap?: boolean }) {
    function select(ids: number[]) {
      if (!ids.length) return;
      toggle(ids);
      p.onChange?.();
    }
    return (
      <List class="flex-1" each={items} estimatedItemSize={24} keyExtractor={(r) => r.key}>
        {(r) => (
          <View
            class="flex-row items-start px-2 gap-2"
            style={{
              minHeight: 24,
              paddingVertical: 3,
              backgroundColor: r().title
                ? colors().chip
                : r().ids.length
                  ? r().added
                    ? colors().addition
                    : colors().removal
                  : undefined,
            }}
          >
            <If when={r().ids.length > 0} else={<View style={{ width: 14 }} />}>
              <Checkbox
                size="sm"
                checked={mark(r().ids) === true}
                indeterminate={mark(r().ids) === "mixed"}
                accessibilityLabel={r().key}
                style={{ flexShrink: 0 }}
                onChange={() => select(r().ids)}
              />
            </If>
            {/* Keep the code outside the checkbox label so wrapped lines share one text column. */}
            <View
              class="flex-1 flex-row items-start gap-1"
              accessible={false}
              tooltip={!p.wrap ? <Hint literal label={r().label} /> : undefined}
              onPress={r().ids.length ? () => select(r().ids) : undefined}
            >
              <If when={r().numbers}>
                <View
                  testID={"patch-gutter:" + r().key}
                  class="flex-row items-start gap-1"
                  style={{ alignSelf: "flex-start", flexShrink: 0 }}
                >
                  <Each of={["before", "after"] as const}>
                    {(side) => (
                      <Text
                        style={{
                          width: Math.ceil(digits * type.meta * 0.65),
                          fontFamily: monoFamily,
                          fontSize: type.meta,
                          fontWeight: 400,
                          color: colors().muted,
                          textAlign: "right",
                          numberOfLines: 1,
                        }}
                      >
                        {String(r().numbers?.[side()] ?? " ")}
                      </Text>
                    )}
                  </Each>
                </View>
              </If>
              <View testID={"patch-text:" + r().key} class="flex-1">
                <Label
                  mono
                  size="meta"
                  text={r().label.split("\n")[0]}
                  wrap={p.wrap}
                  tone={r().title ? "accent" : "ink"}
                />
                <If when={r().label.includes("\n")}>
                  <Label mono size="meta" text={r().label.split("\n")[1]} wrap={p.wrap} />
                </If>
              </View>
            </View>
          </View>
        )}
      </List>
    );
  }
  return { Lines, checked, error, ids: items.filter((i) => !i.title).flatMap((i) => i.ids) };
}
