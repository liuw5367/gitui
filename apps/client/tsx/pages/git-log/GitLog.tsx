import { cleanup, effect, Scroll, signal, untracked, View } from "nsh";
import type { ScrollRef } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppField } from "../../ui/Field";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface LogRow {
  id: string;
  metadata: string;
  command: string;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

interface LogLabels {
  title: string;
  search: string;
  older: string;
  newer: string;
  empty: string;
  noMatches: string;
  readFailed: string;
  more: string;
  expand: string;
  collapse: string;
  truncated: string;
}

interface LogSnapshot {
  visible: boolean;
  repository: string | null;
  days: string[];
  day: string;
  rows: LogRow[];
  error: boolean;
  labels: LogLabels;
}

const emptySnapshot: LogSnapshot = {
  visible: false,
  repository: null,
  days: [],
  day: "",
  rows: [],
  error: false,
  labels: {} as LogLabels,
};

const pageSize = 30;
const collapsedLines = 6;
const collapsedCharacters = 240;

/** TSX 操作日志页面；命令筛选、脱敏、日期读取继续由 Rust 日志服务处理。 */
export function GitLog(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<LogSnapshot>(emptySnapshot);
  const selectedDay = signal("");
  const query = signal("");
  const limit = signal(pageSize);
  const expandedRows = signal<string[]>([]);
  const scrollRef = signal<ScrollRef | undefined>(undefined);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading) return;
      const api = props.api();
      if (!api) return;
      try {
        loading = true;
        const requestedDay = untracked(selectedDay);
        const requestedLimit = untracked(limit);
        const requestedQuery = untracked(query);
        const raw = await api.gitLogSnapshot(requestedDay, requestedLimit, requestedQuery);
        if (!active || raw === lastSnapshot
          || requestedDay !== selectedDay()
          || requestedLimit !== limit()
          || requestedQuery !== query()) return;
        const next = JSON.parse(raw) as LogSnapshot;
        lastSnapshot = raw;
        if (next.repository !== untracked(() => snapshot().repository)) {
          selectedDay.set("");
          expandedRows.set([]);
        }
        snapshot.set(next);
        if (next.day !== selectedDay()) selectedDay.set(next.day);
      } catch {
        // A snapshot requested while its native page owner is closing is stale.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 500);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <If when={snapshot().visible}>
      {() => {
        const activeDay = () => snapshot().day || snapshot().days[0] || "";
        const index = () => snapshot().days.indexOf(activeDay());
        const visibleRows = () => snapshot().rows.slice(0, limit());

        return (
          <View class="absolute inset-0 z-50 flex-col overflow-hidden" style={{ backgroundColor: color("content") }}>
            <View class="flex-row items-center gap-2 border-b p-2" style={{ borderColor: color("line-soft"), backgroundColor: color("content") }}>
              <AppText size="title" class="font-semibold">{snapshot().labels.title}</AppText>
              <View class="flex-1" />
              <AppField
                label={undefined}
                value={query()}
                placeholder={snapshot().labels.search}
                accessibilityLabel={snapshot().labels.search}
                class="w-56"
                onChange={(event) => {
                  query.set(event.value);
                  limit.set(pageSize);
                  scrollRef()?.scrollTo({ y: 0, animated: false });
                }}
              />
              <AppButton tone="ghost" small disabled={index() < 0 || index() >= snapshot().days.length - 1} accessibilityLabel={snapshot().labels.older} onPress={() => {
                selectedDay.set(snapshot().days[index() + 1] ?? activeDay());
                limit.set(pageSize);
                scrollRef()?.scrollTo({ y: 0, animated: false });
              }}>
                <AppText>‹</AppText>
              </AppButton>
              <AppText size="secondary" class="font-mono">{activeDay()}</AppText>
              <AppButton tone="ghost" small disabled={index() <= 0} accessibilityLabel={snapshot().labels.newer} onPress={() => {
                selectedDay.set(snapshot().days[index() - 1] ?? activeDay());
                limit.set(pageSize);
                scrollRef()?.scrollTo({ y: 0, animated: false });
              }}>
                <AppText>›</AppText>
              </AppButton>
            </View>
            <Scroll
              ref={(ref) => scrollRef.set(ref)}
              class="min-h-0 flex-1"
              contentStyle={{ flexDirection: "column" }}
            >
              {snapshot().error ? (
                <View class="p-2"><AppText size="secondary" tone="muted">{snapshot().labels.readFailed}</AppText></View>
              ) : visibleRows().length === 0 ? (
                <View class="p-2"><AppText size="secondary" tone="muted">{query().trim() ? snapshot().labels.noMatches : snapshot().labels.empty}</AppText></View>
              ) : (
                <Each of={[`${query()}|${limit()}|${snapshot().rows.map((row) => row.id).join("\n")}`]}>
                  {() => (
                    <View class="flex-col">
                      {visibleRows().map((row) => (
                        <LogEntry
                          key={row.id}
                          row={row}
                          labels={snapshot().labels}
                          expanded={expandedRows().includes(row.id)}
                          onToggle={() => expandedRows.update((ids) => ids.includes(row.id) ? ids.filter((id) => id !== row.id) : [...ids, row.id])}
                        />
                      ))}
                      {snapshot().rows.length > limit() ? (
                        <View class="items-start p-2">
                          <AppButton tone="ghost" small onPress={() => limit.update((count) => count + pageSize)}>
                            <AppText>{snapshot().labels.more}</AppText>
                          </AppButton>
                        </View>
                      ) : null}
                    </View>
                  )}
                </Each>
              )}
            </Scroll>
          </View>
        );
      }}
    </If>
  );
}

function LogEntry(props: { row: LogRow; labels: LogLabels; expanded: boolean; onToggle: () => void }) {
  const foldable = shouldCollapse(props.row);
  const commandLine = props.row.command.split(/\r\n|\n|\r/)[0] ?? "";
  const preview = Array.from(commandLine).slice(0, collapsedCharacters).join("");
  return (
    <View class="flex-col gap-2 border-b p-2" style={{ borderColor: color("line-soft") }} selectable>
      <View class="flex-row items-center gap-2">
        <AppText size="secondary" class="flex-1">{props.row.metadata}</AppText>
        {foldable ? (
          <AppButton tone="ghost" small onPress={props.onToggle}>
            <AppText>{props.expanded ? props.labels.collapse : props.labels.expand}</AppText>
          </AppButton>
        ) : null}
      </View>
      {props.expanded || !foldable ? (
        <LogDetails row={props.row} labels={props.labels} />
      ) : (
        <CommandLine command={`${preview}${Array.from(commandLine).length < Array.from(props.row.command).length ? "…" : ""}`} />
      )}
    </View>
  );
}

function LogDetails(props: { row: LogRow; labels: LogLabels }) {
  return (
    <View class="flex-col gap-2">
      <CommandLine command={props.row.command} />
      {props.row.stdout ? <CodeText value={`\n${props.row.stdout}`} /> : null}
      {props.row.stderr ? (
        <View class="flex-col gap-1">
          <AppText size="meta">stderr</AppText>
          <CodeText value={props.row.stderr} />
        </View>
      ) : null}
      {props.row.truncated ? <AppText size="secondary">{props.labels.truncated}</AppText> : null}
    </View>
  );
}

function CommandLine(props: { command: string }) {
  const argument = /(?:'[^']*'|\\.|[^\s'\\])+/g;
  const parts: { text: string; color?: string }[] = [];
  let end = 0;
  let index = 0;
  let subcommand = 1;
  let positionalOnly = false;
  let match: RegExpExecArray | null;
  while ((match = argument.exec(props.command)) !== null) {
    const value = match[0];
    if (index === 1 && value === "-C") subcommand = 3;
    const tone = index === 0 || index === subcommand
      ? color("accent-2")
      : !positionalOnly && value.startsWith("-")
        ? color("purple")
        : color("ok");
    positionalOnly ||= value === "--";
    if (end < match.index) parts.push({ text: props.command.slice(end, match.index) });
    parts.push({ text: value, color: tone });
    end = match.index + value.length;
    index += 1;
  }
  if (end < props.command.length) parts.push({ text: props.command.slice(end) });
  return (
    <AppText class="font-mono" selectable>
      {parts.map((part, partIndex) => <AppText key={partIndex} style={{ color: part.color ?? color("text") }}>{part.text}</AppText>)}
    </AppText>
  );
}

function CodeText(props: { value: string }) {
  return <AppText class="font-mono" style={{ fontSize: metrics.codeFont, lineHeight: metrics.codeLine }} selectable>{props.value}</AppText>;
}

function shouldCollapse(row: LogRow): boolean {
  const fields = [row.command, row.stdout, row.stderr];
  const lineCount = fields.reduce((count, field) => {
    if (!field) return count;
    const lines = field.split(/\r\n|\n|\r/).length;
    return count + lines - (/[\r\n]$/.test(field) ? 1 : 0);
  }, 0);
  const characterCount = fields.reduce((count, field) => count + Array.from(field).length, 0);
  return lineCount > collapsedLines || characterCount > collapsedCharacters;
}
