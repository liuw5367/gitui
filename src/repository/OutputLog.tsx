import { monoFamily } from "../platform";
import { uiFamily } from "../design/appearance";
import { t } from "../settings/i18n";
import { Spinner } from "../ui/Spinner";
import { cleanup, Scroll, Text, View, signal } from "nsh";
import { Icon } from "../ui/Icon";
import { colors, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import { formatDuration, formatTimestamp } from "../settings/format";
import {
  commandParts,
  operationCopy,
  operationError,
  type CommandKind,
  type CommandLog,
  type OperationLog,
} from "../git/commandLog";
import type { Workbench } from "./workbench";

function commandColor(kind: CommandKind) {
  const c = colors();
  if (kind === "binary" || kind === "separator") return c.muted;
  if (kind === "subcommand") return c.accent;
  if (kind === "option") return c.modified;
  if (kind === "string") return c.positive;
  return c.ink;
}

function totalDuration(op: OperationLog) {
  if (op.duration !== undefined) return op.duration;
  let total = 0;
  for (const command of op.commands) total += command.ms ?? 0;
  return total;
}

function OutputBlock(p: {
  text: string;
  label: string;
  error?: boolean;
  force: boolean;
  open: () => boolean;
  toggle: () => void;
}) {
  const lines = p.text.split("\n");
  const long = lines.length > 50;
  const shown = () => {
    if (!long || p.force || p.open()) return p.text;
    return lines.slice(0, 10).join("\n") + "\n…";
  };
  return (
    <View
      class="rounded-md"
      style={{ backgroundColor: colors().sidebar, borderWidth: 1, borderColor: colors().line }}
    >
      <View class="pl-2 pr-2 pt-1.5">
        <Label
          text={p.label}
          tone={p.label === "stderr" && p.error ? "negative" : "muted"}
          size="meta"
        />
      </View>
      <View class="gap-1 px-2 pb-2">
        <Selectable>
          <Text style={{ fontFamily: monoFamily, fontSize: type.meta, color: colors().ink }}>
            {shown()}
          </Text>
        </Selectable>
        <If when={long && !p.force}>
          <Button
            small
            label={p.open() ? "Collapse output" : "Show full output"}
            action={p.toggle}
          />
        </If>
      </View>
    </View>
  );
}

function Command(p: {
  command: CommandLog;
  failed: boolean;
  keyPrefix: string;
  expanded: () => Set<string>;
  toggle: (key: string) => void;
}) {
  const c = p.command;
  const bad = c.code !== undefined && c.code !== 0;
  const outKey = p.keyPrefix + (bad ? ":out" : ":output");
  const errKey = p.keyPrefix + ":err";
  // 成功命令的 stdout 和 stderr 都是普通输出，合并展示，避免把进度信息误认为错误。
  const combined =
    (c.stdout ?? "") +
    (c.stdout && c.stderr && !c.stdout.endsWith("\n") ? "\n" : "") +
    (c.stderr ?? "");
  return (
    <View class="gap-2">
      <View class="flex-row items-start gap-2">
        <View class="flex-1 min-w-0">
          <Selectable>
            <Text style={{ fontFamily: monoFamily, fontSize: type.meta, color: colors().ink }}>
              <Each of={commandParts(c.command)}>
                {(part) => (
                  <Text
                    style={{
                      color: commandColor(part().kind),
                      fontWeight: part().kind === "subcommand" ? 600 : 400,
                    }}
                  >
                    {part().text}
                  </Text>
                )}
              </Each>
            </Text>
          </Selectable>
        </View>
        <If when={c.code !== undefined && c.code !== 0}>
          <Label
            text={c.code === null ? t("Stopped") : t("Exit") + " " + c.code}
            tone={p.failed && c.code !== null ? "negative" : "muted"}
            size="meta"
          />
        </If>
      </View>
      <If when={!!combined}>
        <If when={!bad}>
          <OutputBlock
            text={combined}
            label="output"
            force={p.failed}
            open={() => p.expanded().has(outKey)}
            toggle={() => p.toggle(outKey)}
          />
        </If>
        <If when={bad}>
          <If when={!!c.stdout}>
            <OutputBlock
              text={c.stdout ?? ""}
              label="stdout"
              force={p.failed}
              open={() => p.expanded().has(outKey)}
              toggle={() => p.toggle(outKey)}
            />
          </If>
          <If when={!!c.stderr}>
            <OutputBlock
              text={c.stderr ?? ""}
              label="stderr"
              error
              force={p.failed}
              open={() => p.expanded().has(errKey)}
              toggle={() => p.toggle(errKey)}
            />
          </If>
        </If>
      </If>
      <If when={!!c.truncated}>
        <Label text={t("Output truncated")} tone="modified" size="meta" />
      </If>
    </View>
  );
}

export function OutputLog(p: {
  w: Workbench;
  close: () => void;
  maximized: boolean;
  resize: () => void;
}) {
  const w = p.w;
  const visible = () =>
    w.consoleTarget() === null
      ? w.operations()
      : w.operations().filter((op) => op.id === w.consoleTarget());
  cleanup(() => w.consoleTarget.set(null));
  const expanded = signal(new Set<string>());
  function toggle(key: string) {
    expanded.update((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  return (
    <View class="flex-1 overflow-hidden" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center gap-2 pl-3 pr-1"
        style={{
          height: 32,
          backgroundColor: colors().sidebar,
          borderBottomWidth: 1,
          borderColor: colors().line,
        }}
      >
        <Label text={t("Git Console")} bold size="meta" />
        <Label text={w.repo.version + " · " + w.repo.root} tone="muted" size="meta" grow />
        <If when={w.consoleTarget() !== null}>
          <Button small label="Show all operations" action={() => w.consoleTarget.set(null)} />
        </If>
        <If when={w.consoleTarget() === null}>
          <Button
            small
            label="Clear"
            disabled={!w.operations().some((op) => op.state !== "Running")}
            action={() => {
              w.operations.update((rows) => rows.filter((op) => op.state === "Running"));
              expanded.set(new Set<string>());
            }}
          />
        </If>
        <Button
          compact
          label={p.maximized ? "Restore Git Console" : "Maximize Git Console"}
          icon={p.maximized ? "Minimize2" : "Maximize2"}
          action={p.resize}
        />
        <Button compact label="Hide Git Console" icon="Minus" action={p.close} />
      </View>
      <Each of={[w.consoleTarget() ?? 0]}>
        {() => (
          <Scroll class="flex-1">
            <View class="px-3">
              <If when={!visible().length}>
                <View class="py-3">
                  <Label text={t("No Git operations yet")} tone="muted" size="meta" />
                </View>
              </If>
              <Each of={visible()} key={(op) => op.id}>
                {(operation) => (
                  <View
                    testID={"operation-" + operation().id}
                    class="gap-2 py-2"
                    style={{ borderBottomWidth: 1, borderColor: colors().line }}
                  >
                    <View class="flex-row items-center gap-2">
                      <Label text={formatTimestamp(operation().at)} tone="muted" size="meta" mono />
                      <Label text={t(operation().label)} bold size="meta" grow />
                      <If when={operation().state === "Running"}>
                        <Spinner size={12} />
                        <Label text={t("Running…")} tone="accent" size="meta" />
                      </If>
                      <If when={operation().state === "Failed"}>
                        <Icon name="CircleAlert" size={14} color={colors().negative} />
                      </If>
                      <If
                        when={
                          operation().state !== "Running" &&
                          (operation().duration !== undefined ||
                            operation().commands.some((c) => c.ms !== undefined))
                        }
                      >
                        <Label
                          text={formatDuration(totalDuration(operation()))}
                          tone="muted"
                          size="meta"
                        />
                      </If>
                      <If when={operation().commands.length > 0}>
                        <CopyButton
                          tiny
                          text={operationCopy(operation(), formatTimestamp(operation().at))}
                          label="Copy operation"
                        />
                      </If>
                    </View>
                    <Each
                      of={operation().commands}
                      key={(command) => command.id + ":" + command.code + ":" + operation().state}
                    >
                      {(command) => (
                        <View class="pl-1">
                          <Command
                            command={command()}
                            failed={operation().state === "Failed"}
                            keyPrefix={operation().id + ":" + command().id}
                            expanded={expanded}
                            toggle={toggle}
                          />
                        </View>
                      )}
                    </Each>
                    <If when={!!operationError(operation())}>
                      <View
                        class="p-2.5 rounded-md"
                        style={{
                          backgroundColor: colors().sidebar,
                          borderWidth: 1,
                          borderColor: colors().line,
                        }}
                      >
                        <Selectable>
                          <Text
                            style={{
                              color: colors().ink,
                              fontFamily: uiFamily(),
                              fontSize: type.meta,
                            }}
                          >
                            {operationError(operation())}
                          </Text>
                        </Selectable>
                      </View>
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
        )}
      </Each>
    </View>
  );
}
