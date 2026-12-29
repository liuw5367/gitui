import { pickerEscape } from "../ui/listNavigation";
import { filters } from "../git/history";
import { formatDate } from "../settings/format";
import { surface, dialogField } from "../ui/Dialog";
import { Checkbox } from "nsh/base";
import { Check, Mark, boxStyle } from "../ui/Check";
import { t } from "../settings/i18n";
import { cleanup, computed, Scroll, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { Button, ListStatus, Label, Segments } from "../ui/Controls";
import { colors, layout } from "../design/theme";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Filters(p: { w: Workbench; width: number; height: number; close: () => void }) {
  const w = p.w;
  const composing = pickerEscape(p.close);
  cleanup(() => w.cancel("Authors"));
  const tab = signal(w.filterTab());
  const query = signal("");
  const names = signal<string[]>([]);
  const branches = signal(w.branches());
  const authors = signal(w.authors());
  const extra = signal(w.options());
  const error = signal("");
  const more = () => tab() === "More";
  function days(n: number) {
    const d = new Date();
    d.setDate(d.getDate() - n + 1);
    extra.set({
      ...extra(),
      since: formatDate(d.getTime() / 1000, true, "Absolute").slice(0, 10),
      until: "",
    });
  }
  const branch = () => tab() === "Branches";
  const chosen = () => (branch() ? branches() : authors());
  function switchTab(value: string) {
    query.set("");
    tab.set(value);
    if (!more() && !branch() && !names().length)
      void w.read(
        "Authors",
        async (git) => {
          const unique = new Set<string>();
          let tail = "";
          await git.run(["log", "--all", "--no-show-signature", "--format=%an <%ae>"], {
            chunk: (text) => {
              const lines = (tail + text).split("\n");
              tail = lines.pop()!;
              for (const line of lines) if (line) unique.add(line);
            },
          });
          if (tail) unique.add(tail);
          return [...unique].sort();
        },
        (list) => names.set(list),
      );
  }
  if (!more() && !branch()) switchTab("Authors");
  const options = computed(() => {
    const values = branch()
      ? w
          .refs()
          .filter((r) => r.kind !== "Tags")
          .map((r) => r.full)
      : [...w.recentAuthors().filter((v) => names().includes(v)), ...names()];
    const search = query().trim().toLowerCase();
    return [...new Set([...values, ...chosen()])].filter((value) =>
      value.toLowerCase().includes(search),
    );
  });
  const selected = computed(() => new Set(chosen()));
  const canAdd = computed(() => options().some((value) => !selected().has(value)));
  function selectMatches() {
    if (!canAdd()) return;
    // 只合并当前匹配的完整身份，保留此前其他搜索中选中的项目。
    (branch() ? branches : authors).set([...new Set([...chosen(), ...options()])]);
  }
  function toggle(value: string) {
    const next = chosen().includes(value)
      ? chosen().filter((v) => v !== value)
      : [...chosen(), value];
    if (branch()) branches.set(next);
    else authors.set(next);
  }
  // 按未搜索时的候选数估算高度，打字时保持按钮和搜索框位置稳定。
  const rows = () => Math.max(2, Math.min(7, branch() ? w.refs().length : names().length));
  const height = () =>
    64 + layout.segment + layout.field + (layout.fileRow + 6) * rows() + layout.button;
  // 为原生控件的边框和文字行高留出余量，较矮窗口仍可滚动。
  const moreHeight = () =>
    24 +
    (layout.segment + 4) * 2 +
    layout.button +
    9 +
    16 +
    layout.field * 2 +
    36 +
    32 +
    20 +
    (error() ? 24 : 0);
  return (
    <View
      class="absolute p-3 gap-2 shadow-lg"
      style={{
        ...surface("popover"),
        top: 40,
        right: p.width > 670 ? 172 : 12,
        width: Math.min(382, p.width - 24),
        height: Math.min(more() ? moreHeight() : height(), p.height - 52),
      }}
    >
      <Segments
        label="Filter by"
        value={tab()}
        options={["Branches", "Authors", "More"]}
        change={switchTab}
      />
      <If when={more()}>
        <Scroll class="flex-1">
          <View class="gap-2">
            <Input
              onCompositionChange={(e) => composing.set(e.composing)}
              accessibilityLabel="History path"
              placeholder={t("File or directory")}
              value={extra().path ?? ""}
              style={dialogField()}
              onChange={(e) => extra.set({ ...extra(), path: e.value })}
            />
            <View class="flex-row gap-1 items-center">
              <Label grow text={t("Commit date")} size="meta" />
              <Button small labelSize="small" label="7 days" action={() => days(7)} />
              <Button small labelSize="small" label="30 days" action={() => days(30)} />
              <Button
                small
                labelSize="small"
                label="Any date"
                action={() => extra.set({ ...extra(), since: "", until: "" })}
              />
            </View>
            <View class="flex-row gap-1 items-center">
              <Input
                onCompositionChange={(e) => composing.set(e.composing)}
                class="flex-1"
                accessibilityLabel="Since date"
                placeholder="YYYY-MM-DD"
                value={extra().since ?? ""}
                style={dialogField()}
                onChange={(e) => extra.set({ ...extra(), since: e.value })}
              />
              <Label text="–" />
              <Input
                onCompositionChange={(e) => composing.set(e.composing)}
                class="flex-1"
                accessibilityLabel="Until date"
                placeholder="YYYY-MM-DD"
                value={extra().until ?? ""}
                style={dialogField()}
                onChange={(e) => extra.set({ ...extra(), until: e.value })}
              />
            </View>
            <Segments
              label="Commit type"
              options={["All", "Merges", "Non-merges"]}
              value={extra().merges || "All"}
              change={(v) => extra.set({ ...extra(), merges: v === "All" ? "" : v })}
            />
            <View class="flex-row items-center gap-3">
              <Check
                small
                label="First parent"
                hint="Follow only the first parent of merge commits."
                checked={!!extra().firstParent}
                action={() => extra.set({ ...extra(), firstParent: !extra().firstParent })}
              />
              <Check
                small
                label="Match case"
                hint="Match case in commit message and author searches."
                checked={!!extra().matchCase}
                action={() => extra.set({ ...extra(), matchCase: !extra().matchCase })}
              />
              <Check
                small
                label="Regex"
                hint="Search commit messages using extended regular expressions."
                checked={!!extra().regex}
                action={() => extra.set({ ...extra(), regex: !extra().regex })}
              />
            </View>
            <If when={!!error()}>
              <Label tone="negative" text={error()} size="meta" />
            </If>
          </View>
        </Scroll>
      </If>
      <If when={!more()}>
        <View class="flex-row items-center gap-1">
          <Input
            onCompositionChange={(e) => composing.set(e.composing)}
            class="flex-1"
            accessibilityLabel="Filter options"
            value={query()}
            onChange={(e) => query.set(e.value)}
            placeholder={t(branch() ? "Find branch" : "Find author or email")}
            style={dialogField()}
          />
          <If when={branch() && !!w.current()}>
            <Button
              small
              labelSize="small"
              label="Current"
              action={() => branches.set([w.current()!.full])}
            />
          </If>
          <Button
            label="Select all"
            disabled={!canAdd() || (!branch() && w.busy().includes("Authors"))}
            action={selectMatches}
          />
        </View>
        <If when={!options().length || !!w.errors()[branch() ? "Branches" : "Authors"]}>
          <ListStatus
            error={w.errors()[branch() ? "Branches" : "Authors"]}
            loading={w.busy().includes(branch() ? "Branches" : "Authors")}
            filtered={!!query().trim()}
            empty={branch() ? "No branches" : "No authors"}
          />
        </If>
        <List
          class="flex-1"
          each={options()}
          keyExtractor={(v) => v}
          estimatedItemSize={layout.fileRow + 6}
          separator={<View style={{ height: 2 }} />}
        >
          {(value) => (
            <Checkbox
              checked={selected().has(value())}
              accessibilityLabel={"Filter " + value()}
              class="flex-row items-center px-2 gap-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
              style={{ height: layout.fileRow + 4 }}
              onChange={() => toggle(value())}
              indicatorClass="items-center justify-center"
              indicatorStyle={boxStyle(selected().has(value()))}
              indicator={<Mark state={selected().has(value())} />}
            >
              <If when={branch()}>
                <Icon
                  name={value().startsWith("refs/remotes/") ? "Cloud" : "GitBranch"}
                  size={14}
                  color={colors().muted}
                />
              </If>
              <Label
                text={branch() ? value().slice(value().indexOf("/", 5) + 1) : value()}
                grow
                size="meta"
              />
            </Checkbox>
          )}
        </List>
      </If>
      <View
        class="flex-row items-center gap-2 pt-2"
        style={{ borderTopWidth: 1, borderColor: colors().line }}
      >
        <Label
          grow
          tone="muted"
          size="small"
          text={
            t("Branches") + " " + branches().length + " · " + t("Authors") + " " + authors().length
          }
        />
        <Button
          label="Clear"
          action={() => {
            extra.set({});
            error.set("");
            branches.set([]);
            authors.set([]);
          }}
        />
        <Button label="Cancel" action={p.close} />
        <Button
          primary
          dialogKey="enter"
          dialogKeyDisabled={composing()}
          label="Apply"
          action={() => {
            try {
              filters({ text: "", options: extra() });
            } catch (e) {
              error.set(String(e));
              switchTab("More");
              return;
            }
            w.options.set(extra());
            w.recentAuthors.set([...new Set([...authors(), ...w.recentAuthors()])].slice(0, 8));
            w.branches.set(branches());
            w.authors.set(authors());
            w.applyFilters();
            p.close();
          }}
        />
      </View>
    </View>
  );
}
