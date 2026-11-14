import { List, signal, View } from "nsh";
import { blame, pageSize, type Line } from "../git/blame";
import { commitById } from "../git/history";
import { shortSha } from "../git/parse";
import { formatDate } from "../settings/format";
import { t } from "../settings/i18n";
import { colors } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { CopyButton } from "../ui/Copy";
import type { Workbench } from "./workbench";

export function Blame(p: { w: Workbench; sha: string; path: string; close: () => void }) {
  const w = p.w;
  const rows = signal<Line[]>([]);
  const start = signal(1);
  const more = signal(false);
  const loading = () => w.busy().includes("Version");
  function load(first: number) {
    void w.read(
      "Version",
      (git) => blame(git, p.sha, p.path, first),
      (lines) => {
        start.set(first);
        rows.set(lines.slice(0, pageSize));
        more.set(lines.length > pageSize);
      },
    );
  }
  function open(line: Line) {
    void w.read(
      "Version",
      (git) => commitById(git, line.sha),
      (commit) => {
        if (commit) w.select(commit);
      },
    );
  }
  load(1);
  return (
    <View class="absolute inset-0" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center gap-2 px-3 h-10"
        style={{ backgroundColor: colors().toolbar }}
      >
        <Label text={t("Blame") + " · " + shortSha(p.sha)} bold />
        <Label text={p.path} grow />
        <Button
          label="Previous page"
          icon="ArrowUp"
          compact
          disabled={loading() || start() === 1}
          action={() => load(start() - pageSize)}
        />
        <Button
          label="Next page"
          icon="ArrowDown"
          compact
          disabled={loading() || !more()}
          action={() => load(start() + pageSize)}
        />
        <Button label="Close versions" compact icon="X" action={p.close} />
      </View>
      <If when={loading() || w.errors().Version || !rows().length}>
        <Label
          text={w.errors().Version || t(loading() ? "Loading…" : "Empty file")}
          tone={w.errors().Version ? "negative" : "muted"}
        />
      </If>
      <Each of={[start()]}>
        {() => (
          <List
            class="flex-1"
            each={rows()}
            estimatedItemSize={28}
            keyExtractor={(line) => String(line.number)}
          >
            {(line) => (
              <View
                class="flex-row items-center px-2 gap-2 hover:bg-black/5 dark:hover:bg-white/10"
                style={{ height: 28 }}
              >
                <View
                  role="button"
                  accessibilityLabel={"Line commit " + line().number}
                  onPress={() => open(line())}
                  tooltip={
                    <Hint
                      label={
                        line().author + " · " + formatDate(line().time, true) + " · " + line().title
                      }
                    />
                  }
                  class="flex-row gap-2"
                  style={{ width: 196 }}
                >
                  <Label mono size="small" text={shortSha(line().sha)} tone="accent" />
                  <Label size="meta" text={line().author} grow />
                </View>
                <Label mono size="small" text={String(line().number)} tone="muted" />
                <Label mono size="meta" grow text={line().text} />
                <CopyButton label={"Copy line " + line().number} text={line().text} />
              </View>
            )}
          </List>
        )}
      </Each>
    </View>
  );
}
