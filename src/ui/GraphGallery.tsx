import { computed, signal, View } from "nsh";
import { graph, graphWidth } from "../git/graph";
import { colors, focusRing, layout, rowHover, rowSelection } from "../design/theme";
import { Graph } from "./Graph";
import { Label } from "./Controls";
import { RefBadges } from "./RefBadges";
import { Check } from "./Check";

const rows = [
  { sha: "a20349bd", parents: ["ab6425ce"], title: "Prepare release" },
  {
    sha: "ab6425ce",
    parents: ["201fe032", "31415926", "ebb002ac"],
    title: "Merge editor and search",
  },
  { sha: "31415926", parents: ["7da7890f"], title: "Restore editor selection" },
  { sha: "ebb002ac", parents: ["7da7890f"], title: "Index file names" },
  { sha: "201fe032", parents: ["ac120f83", "7da7890f"], title: "Merge shared controls" },
  { sha: "7da7890f", parents: ["ac120f83"], title: "Share search field" },
  { sha: "ac120f83", parents: ["0ab12345"], title: "Add sidebar" },
  { sha: "0ab12345", parents: [], title: "Initial commit" },
];
const lanes = graph(rows);
const refs = [
  {
    kind: "Local",
    name: "main",
    full: "refs/heads/main",
    mergedRemote: "refs/remotes/origin/main",
  },
  { kind: "Tags", name: "v1.0", full: "refs/tags/v1.0" },
  { kind: "Tags", name: "stable", full: "refs/tags/stable" },
] as const;

export function GraphGallery() {
  const selected = signal(1),
    hover = signal<number | null>(null),
    focused = signal(false),
    detached = signal(false),
    compact = signal(false);
  const focus = computed(() => {
    const index = hover() ?? selected();
    return {
      index,
      sha: rows[index].sha,
      parents: new Set(rows[index].parents),
      hover: hover() !== null,
    };
  });
  return (
    <View class="gap-3">
      <View class="flex-row gap-3">
        <Check
          label="Detached HEAD"
          checked={detached()}
          action={() => detached.set(!detached())}
        />
        <Check label="Compact graph" checked={compact()} action={() => compact.set(!compact())} />
      </View>
      <View onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
        <Each of={rows}>
          {(row, i) => {
            const lane = () => lanes.get(row().sha)!;
            return (
              <View
                role="button"
                focusable
                accessibilityLabel={"Inspect " + row().sha}
                onMouseEnter={() => hover.set(i())}
                onMouseLeave={() => hover.set(null)}
                onPress={() => selected.set(i())}
                class="flex-row items-center gap-2 px-2"
                focusVisibleStyle={{ ...focusRing(), outlineOffset: -2 }}
                hoverStyle={rowHover(selected() === i(), focused())}
                style={{
                  height: layout.historyRow,
                  backgroundColor: rowSelection(selected() === i(), focused()),
                }}
              >
                <Graph
                  row={lane()}
                  index={i()}
                  width={graphWidth(lanes, compact() ? 2 : 8)}
                  head={i() === (detached() ? 2 : 0)}
                  focus={focus()}
                />
                <Label text={row().title} grow />
                <RefBadges
                  items={
                    i() === 0
                      ? [...refs]
                      : i() === 2
                        ? [
                            {
                              kind: "Local",
                              name: "feature/editor/restore-selection",
                              full: "refs/heads/feature/editor/restore-selection",
                            },
                          ]
                        : []
                  }
                  wide={!compact()}
                  narrow={compact()}
                  lane={lane().tone}
                  head={i() === (detached() ? 2 : 0)}
                />
                <Label mono size="meta" tone="muted" text={row().sha} />
              </View>
            );
          }}
        </Each>
      </View>
      <Label
        mono
        wrap
        text={rows[selected()].sha + " ← " + (rows[selected()].parents.join(", ") || "Root")}
      />
    </View>
  );
}
