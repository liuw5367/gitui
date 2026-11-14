import { CopyButton } from "../ui/Copy";
import { effect, Scroll, signal, View } from "nsh";
import type { ScrollRef } from "nsh/types";
import { DiffView, Input } from "nsh/base";
import { colors, transition, type } from "../design/theme";
import { Button, Label, Segments } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import type { Workspace } from "./model";

export function History(p: { model: Workspace }) {
  const w = p.model;
  const size = signal({ width: 850, height: 660 });
  const split = signal(0.51);
  const historyHeight = () => Math.max(145, Math.min(size().height - 154, size().height * split()));
  const mode = signal("Unified");
  const compact = () => size().width < 640;
  let start = 0;
  let scroll: ScrollRef | undefined;
  const matches = () =>
    w.commits.filter((c) =>
      [c.title, c.author, c.sha].join(" ").toLowerCase().includes(w.search().trim().toLowerCase()),
    );
  effect(() => {
    const index = w.selected();
    if (w.tab() === "Branches" && index !== null) scroll?.scrollTo({ y: index * 36 });
  });
  return (
    <View class="flex-1" onLayout={(e) => size.set(e.bounds.size)}>
      <If when={!w.full()}>
        <View
          style={{ height: w.file() ? historyHeight() : size().height }}
          class="overflow-hidden"
        >
          <View class="flex-row items-center px-4 gap-2 h-12">
            <Label text="History" size="title" bold />
            <Label text={String(matches().length)} size="meta" tone="muted" />
            <View class="flex-1" />
            <View
              class="flex-row items-center px-2 gap-1 rounded-md"
              style={{ backgroundColor: colors().sidebar }}
            >
              <Icon name="Search" color={colors().muted} size={14} />
              <Input
                value={w.search()}
                onChange={(e) => w.search.set(e.value)}
                placeholder="Search commits"
                style={{
                  width: compact() ? 128 : 190,
                  height: 27,
                  color: colors().ink,
                  fontSize: type.meta,
                }}
              />
            </View>
          </View>
          <View
            class="flex-row items-center h-7 px-4 gap-3"
            style={{
              backgroundColor: colors().toolbar,
              borderTopWidth: 1,
              borderBottomWidth: 1,
              borderColor: colors().line,
            }}
          >
            <Label text="Commit" tone="muted" size="meta" grow />
            <If when={!compact()}>
              <View style={{ width: 104 }}>
                <Label text="Author" tone="muted" size="meta" />
              </View>
            </If>
            <View style={{ width: 72 }}>
              <Label text="Date" tone="muted" size="meta" />
            </View>
            <View style={{ width: 65 }}>
              <Label text="SHA" tone="muted" size="meta" />
            </View>
          </View>
          <Scroll
            class="flex-1"
            ref={(node) => {
              scroll = node;
            }}
          >
            <Each of={matches()}>
              {(commit, i) => (
                <View
                  class="flex-row items-center px-4 gap-3 hover:bg-black/5 dark:hover:bg-white/10"
                  role="button"
                  onPress={() => w.select(w.commits.indexOf(commit()))}
                  style={{
                    height: 36,
                    backgroundColor:
                      w.commits[w.selected() ?? -1] === commit() ? colors().selected : undefined,
                  }}
                >
                  <View class="items-center justify-center" style={{ width: 14, height: 36 }}>
                    <View
                      style={{
                        width: 2,
                        height: 14,
                        backgroundColor: i() ? colors().accent : undefined,
                      }}
                    />
                    <View
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 5,
                        borderWidth: 2,
                        borderColor: colors().accent,
                        backgroundColor: i() ? colors().canvas : colors().accent,
                      }}
                    />
                    <View
                      style={{
                        width: 2,
                        height: 14,
                        backgroundColor: i() + 1 < matches().length ? colors().accent : undefined,
                      }}
                    />
                  </View>
                  <If when={!compact() && commit() === w.commits[0]}>
                    <View
                      class="px-1.5 py-0.5 rounded"
                      style={{ backgroundColor: colors().selected }}
                    >
                      <Label text={w.repo.branch} size="small" tone="accent" bold />
                    </View>
                  </If>
                  <Label text={commit().title} grow />
                  <If when={!compact()}>
                    <View style={{ width: 104 }}>
                      <Label text={commit().author} size="meta" tone="muted" />
                    </View>
                  </If>
                  <View style={{ width: 72 }}>
                    <Label text={commit().date} size="meta" tone="muted" />
                  </View>
                  <View style={{ width: 65 }}>
                    <Label text={commit().sha.slice(0, 8)} size="small" mono tone="muted" />
                  </View>
                </View>
              )}
            </Each>
            <If when={!matches().length}>
              <View class="items-center py-8">
                <Label text="No matching commits" tone="muted" />
              </View>
            </If>
          </Scroll>
        </View>
      </If>
      <If when={w.file()}>
        {(file) => (
          <View class="flex-1">
            <If when={!w.full()}>
              <View
                accessibilityLabel="Resize diff"
                style={{ height: 7, cursor: "row-resize", justifyContent: "center" }}
                onTouchStart={(e) => {
                  start = historyHeight() - e.pageY;
                }}
                onTouchMove={(e) => {
                  const height = size().height;
                  split.set(Math.max(145, Math.min(height - 154, start + e.pageY)) / height);
                }}
              >
                <View style={{ height: 1, backgroundColor: colors().line }} />
              </View>
            </If>
            <View class="flex-row items-center pl-4 pr-2 gap-2 h-10">
              <Icon name="FileCode" color={colors().muted} />
              <Label text={file().path} bold grow />
              <CopyButton label="Copy path" text={file().path} />
              <View style={{ width: 146 }}>
                <Segments
                  label="Diff layout"
                  options={["Unified", "Split"]}
                  value={mode()}
                  change={(v) => mode.set(v)}
                />
              </View>
              <Button
                label={w.full() ? "Restore" : "Maximize"}
                icon={w.full() ? "Minimize2" : "Maximize2"}
                compact
                action={() => {
                  transition();
                  w.full.set(!w.full());
                }}
              />
              <Button label="Close diff" icon="X" compact action={() => w.showFile(null)} />
            </View>
            <DiffView
              class="flex-1"
              oldValue={file().before}
              newValue={file().after}
              layout={mode() === "Split" ? "split" : "unified"}
              lineNumbers
              language={file().path.endsWith(".md") ? "markdown" : "typescript"}
              fontSize={type.meta}
            />
          </View>
        )}
      </If>
    </View>
  );
}
