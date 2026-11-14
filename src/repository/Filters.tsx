import { t } from "../settings/i18n";
import { cleanup, computed, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { fieldStyle, Button, Label, Segments } from "../ui/Controls";
import { colors, layout } from "../design/theme";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Filters(p: { w: Workbench; width: number; height: number; close: () => void }) {
  const w = p.w;
  cleanup(() => w.cancel("Authors"));
  const tab = signal(w.filterTab());
  const query = signal("");
  const names = signal<string[]>([]);
  const branches = signal(w.branches());
  const authors = signal(w.authors());
  const branch = () => tab() === "Branches";
  const chosen = () => (branch() ? branches() : authors());
  function switchTab(value: string) {
    query.set("");
    tab.set(value);
    if (!branch() && !names().length)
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
  if (!branch()) switchTab("Authors");
  const options = computed(() => {
    const values = branch()
      ? w
          .refs()
          .filter((r) => r.kind !== "Tags")
          .map((r) => r.full)
      : names();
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
  const height = () => 64 + layout.segment + layout.field + layout.button * (rows() + 1);
  return (
    <View
      class="absolute p-3 gap-2 rounded-xl shadow-lg"
      style={{
        top: 44,
        right: p.width > 670 ? 172 : 12,
        width: Math.min(382, p.width - 24),
        height: Math.min(height(), p.height - 52),
        backgroundColor: colors().canvas,
        borderColor: colors().line,
        borderWidth: 1,
      }}
    >
      <Segments
        label="Filter by"
        value={tab()}
        options={["Branches", "Authors"]}
        change={switchTab}
      />
      <View class="flex-row items-center gap-1">
        <Input
          class="flex-1"
          accessibilityLabel="Filter options"
          value={query()}
          onChange={(e) => query.set(e.value)}
          placeholder={t(branch() ? "Find branch" : "Find author or email")}
          style={fieldStyle()}
        />
        <Button
          label="Select all"
          disabled={!canAdd() || (!branch() && w.busy().includes("Authors"))}
          action={selectMatches}
        />
      </View>
      <If when={!branch() && !!w.errors().Authors}>
        <Label text={w.errors().Authors} tone="negative" />
      </If>
      <If when={!options().length && (branch() || !w.errors().Authors)}>
        <Label
          text={t(!branch() && w.busy().includes("Authors") ? "Loading authors…" : "No results")}
          tone="muted"
        />
      </If>
      <List
        class="flex-1"
        each={options()}
        keyExtractor={(v) => v}
        estimatedItemSize={layout.button + 2}
        separator={<View style={{ height: 2 }} />}
      >
        {(value) => (
          <View
            role="button"
            focusable
            accessibilityLabel={"Filter " + value()}
            class="flex-row items-center px-2 gap-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            style={{
              height: layout.button,
              backgroundColor: selected().has(value()) ? colors().selected : undefined,
            }}
            onPress={() => toggle(value())}
          >
            <Icon
              name={selected().has(value()) ? "SquareCheck" : "Square"}
              size={14}
              color={selected().has(value()) ? colors().accent : colors().muted}
            />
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
          </View>
        )}
      </List>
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
            branches.set([]);
            authors.set([]);
          }}
        />
        <Button label="Cancel" action={p.close} />
        <Button
          primary
          label="Apply"
          action={() => {
            w.branches.set(branches());
            w.authors.set(authors());
            w.loadHistory();
            p.close();
          }}
        />
      </View>
    </View>
  );
}
