import { List, signal, View } from "nsh";
import { colors } from "../../design/theme";
import { Checkbox } from "nsh-ui";
import { selectionState } from "../Check";
import { Label } from "../Controls";
import { changed, parsePatch } from "../../git/partial";

export function patchLines(patch: string) {
  const checked = signal(new Set<number>());
  const items: { key: string; label: string; ids: number[]; title: boolean; added?: boolean }[] =
    [];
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
          label:
            String(line.before ?? "").padStart(5) +
            " " +
            String(line.after ?? "").padStart(5) +
            "  " +
            line.raw,
          title: false,
          added: line.raw[0] === "+",
          ids: changed(line) ? [line.id] : [],
        });
    }
  } catch (e) {
    error = String(e);
  }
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
  function Lines(p: { onChange?: () => void }) {
    return (
      <List class="flex-1" each={items} estimatedItemSize={24} keyExtractor={(r) => r.key}>
        {(r) => (
          <If
            when={r().ids.length > 0}
            else={
              <View
                class="flex-row items-center px-2 gap-2"
                style={{ height: 24, backgroundColor: r().title ? colors().chip : undefined }}
              >
                <View style={{ width: 14 }} />
                <Label mono size="meta" text={r().label} grow tone={r().title ? "accent" : "ink"} />
              </View>
            }
          >
            <Checkbox
              size="sm"
              checked={mark(r().ids) === true}
              indeterminate={mark(r().ids) === "mixed"}
              accessibilityLabel={r().key}
              class="flex-row items-center px-2 gap-2"
              style={{
                height: 24,
                backgroundColor: r().title
                  ? colors().chip
                  : r().ids.length
                    ? r().added
                      ? colors().addition
                      : colors().removal
                    : undefined,
              }}
              onChange={() => {
                if (r().ids.length) {
                  toggle(r().ids);
                  p.onChange?.();
                }
              }}
            >
              <Label mono size="meta" text={r().label} grow tone={r().title ? "accent" : "ink"} />
            </Checkbox>
          </If>
        )}
      </List>
    );
  }
  return { Lines, checked, error, ids: items.filter((i) => !i.title).flatMap((i) => i.ids) };
}
