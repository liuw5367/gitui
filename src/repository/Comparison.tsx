import { computed, cleanup, effect, signal, untracked, View } from "nsh";
import { colors } from "../design/theme";
import { commits, format, shortSha, type Commit } from "../git/parse";
import { rangeArgs, type Endpoint, type Range } from "../git/range";
import { formatDate } from "../settings/format";
import { chinese, t } from "../settings/i18n";
import { Button, Hint, Label } from "../ui/Controls";
import { MenuTrigger } from "../ui/MenuTrigger";
import { Sha } from "../ui/Sha";
import type { Workbench } from "./workbench";

export function Comparison(p: { w: Workbench; range: Range }) {
  const w = p.w;
  const relation = signal<number[]>([]);
  effect(() => {
    const range = p.range;
    untracked(() => {
      relation.set([]);
      if (!range.from || !range.to) return;
      const sides = range.from.sha + "..." + range.to.sha;
      void w.read(
        "Comparison counts",
        async (git) => {
          rangeArgs(range);
          return (await git.run(["rev-list", "--left-right", "--count", sides, "--"]))
            .trim()
            .split("\t")
            .map(Number);
        },
        (counts) => relation.set(counts),
      );
    });
    cleanup(() => untracked(() => w.cancel("Comparison counts")));
  });
  const totals = computed(() => {
    let added = 0,
      deleted = 0;
    for (const file of w.detail().files) {
      added += file.added ?? 0;
      deleted += file.deleted ?? 0;
    }
    return [added, deleted];
  });
  const loaded = signal<Commit[]>([]);
  const key = "Comparison summaries";
  effect(() => {
    const range = p.range;
    const ends = [range.from, range.to].filter((e): e is Endpoint => !!e);
    untracked(() => {
      const known = [...loaded(), ...w.picked(), ...w.history()];
      const found = ends.flatMap((e) => known.find((c) => c.sha === e.sha) ?? []);
      loaded.set(found);
      const missing = ends.filter((e) => !found.some((c) => c.sha === e.sha));
      if (!missing.length) return;
      void w.read(
        key,
        async (git) => {
          rangeArgs(range);
          return commits(
            await git.run([
              "log",
              "--no-walk=unsorted",
              "--no-show-signature",
              "-z",
              "--format=" + format,
              ...missing.map((e) => e.sha),
              "--",
            ]),
          );
        },
        (rows) => loaded.set([...found, ...rows]),
      );
    });
    cleanup(() => untracked(() => w.cancel(key)));
  });
  const name = (e: Endpoint | null) => (e ? shortSha(e.sha) : "Local");
  return (
    <View class="gap-1" accessibilityLabel={name(p.range.from) + " → " + name(p.range.to)}>
      <View class="flex-row items-center gap-1">
        <Label grow bold text={t("Compare")} />
        <Button
          compact
          small
          icon="ArrowDownUp"
          label="Swap sides"
          action={() => w.compare({ from: p.range.to, to: p.range.from })}
        />
        <MenuTrigger
          small
          icon="Ellipsis"
          accessibilityLabel="Comparison options"
          items={[
            { id: "from", label: chinese() ? "更换起点…" : "Change source…" },
            { id: "to", label: chinese() ? "更换终点…" : "Change target…" },
            ...(p.range.from && p.range.to
              ? (["from", "to"] as const).map((side) => ({
                  id: "only:" + side,
                  label: t("Only in") + " " + p.range[side]!.label,
                }))
              : []),
            ...(p.range.from && p.range.to
              ? [{ id: "base", label: t("Merge base"), disabled: w.busy().includes("Merge base") }]
              : []),
            ...[p.range.from, p.range.to].flatMap((end, i) =>
              end
                ? [
                    {
                      id: end.sha + "-" + i,
                      label: (chinese() ? "定位提交 " : "Reveal in History · ") + shortSha(end.sha),
                    },
                  ]
                : [],
            ),
          ]}
          onSelect={(e) => {
            if (e.id === "from" || e.id === "to") {
              const side = e.id,
                range = p.range;
              w.askRevision((sha, _, label) => {
                if (w.range() === range) w.compare({ ...range, [side]: { sha, label } });
              });
            } else if (e.id.startsWith("only:"))
              w.onlyIn(p.range, e.id === "only:from" ? "from" : "to");
            else if (e.id === "base") w.compareBase();
            else w.jump(e.id.split("-")[0]);
          }}
        />
        <Button compact small icon="X" label="Exit comparison" action={() => w.compare(null)} />
      </View>
      <If when={relation().length === 2}>
        <View class="flex-row items-center gap-2">
          <Each of={["to", "from"] as const}>
            {(side, i) => (
              <View
                role="button"
                onPress={() => w.onlyIn(p.range, side())}
                tooltip={
                  <Hint literal label={t("Only in") + " " + (p.range[side()]?.label ?? "")} />
                }
              >
                <Label
                  tone="accent"
                  size="meta"
                  text={
                    (i() === 0
                      ? chinese()
                        ? "领先 "
                        : "Ahead "
                      : chinese()
                        ? "落后 "
                        : "Behind ") + relation()[1 - i()]
                  }
                />
              </View>
            )}
          </Each>
        </View>
      </If>
      <If when={w.detail().files.length}>
        <Label
          tone="muted"
          size="meta"
          text={
            t("Files") + " " + w.detail().files.length + "   +" + totals()[0] + "   −" + totals()[1]
          }
        />
      </If>
      <Each of={[p.range.from, p.range.to].map((end, i) => ({ end, i }))}>
        {(row) => {
          const end = () => row().end;
          const c = () => loaded().find((c) => c.sha === end()?.sha);
          const ref = () => (end()?.label === name(end()) ? "" : end()?.label);
          const title = () => (end() ? c()?.title || "…" : t("Working Tree"));
          return (
            <View class="flex-row gap-2">
              <View class="items-center" style={{ width: 10 }}>
                <View
                  style={{
                    position: "absolute",
                    width: 1,
                    backgroundColor: colors().line,
                    top: row().i ? -5 : 9,
                    bottom: row().i ? undefined : -5,
                    height: row().i ? 14 : undefined,
                  }}
                />
                <View
                  style={{
                    marginTop: 5,
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    borderWidth: 1.5,
                    borderColor: colors().accent,
                    backgroundColor: row().i ? colors().accent : colors().sidebar,
                  }}
                />
              </View>
              <View class="flex-1">
                <If when={ref()}>
                  {(label) => (
                    <Label
                      text={label() === "Merge base" ? t("Merge base") : label()}
                      size="small"
                      tone="accent"
                    />
                  )}
                </If>
                <View
                  role="button"
                  accessibilityLabel={(row().i ? "To " : "From ") + name(end())}
                  disabled={!end()}
                  tooltip={<Hint label={title() + (c() ? " · " + c()!.author : "")} />}
                  onPress={() => {
                    const e = end();
                    if (e) w.jump(e.sha);
                  }}
                >
                  <Label bold size="meta" text={title()} />
                </View>
                <View class="flex-row items-center gap-1" style={{ minHeight: 20 }}>
                  <Label
                    grow
                    size="small"
                    tone="muted"
                    text={c() ? formatDate(c()!.time, true) : end() ? "" : w.head()}
                  />
                  <If when={end()}>{(e) => <Sha tiny value={e().sha} />}</If>
                </View>
              </View>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
