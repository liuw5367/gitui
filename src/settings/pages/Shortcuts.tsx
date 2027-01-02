import { ShortcutCaps } from "../../ui/ShortcutCaps";
import { windows } from "../../platform";
import { surface, footer, Heading } from "../../ui/Dialog";
import { cleanup, keymap, Scroll, signal, View } from "nsh";
import { Input, InputGroup, InputGroupAddon } from "nsh-ui";
import type { KeyEvent, ViewRef } from "nsh/types";
import {
  actions,
  allowed,
  defaultKeys,
  ids,
  recorded,
  type Action,
  type Bindings,
} from "../actions";
import { chinese as zh, t } from "../i18n";
import { Button, Label } from "../../ui/Controls";
import { colors } from "../../design/theme";
import { SettingsCard } from "../SettingsCard";

type Props = { value: Bindings; change: (next: Bindings) => void };
const title = (id: Action) => actions[id][zh() ? 2 : 1];
const label = (key: string) => (key ? keymap.label(key) : zh() ? "未设置" : "Unassigned");

function Recorder(p: Props & { id: Action; initial?: string; close: () => void }) {
  const candidate = signal(p.initial);
  const error = signal(false);
  const conflict = () =>
    ids.find((id) => id !== p.id && !!candidate() && p.value[id] === candidate());
  cleanup(keymap.bind("escape", p.close));
  let field: ViewRef | undefined;
  const timer = setTimeout(() => field?.focus(), 60);
  cleanup(() => clearTimeout(timer));
  function capture(e: KeyEvent) {
    if (e.repeat || ["Meta", "Shift", "Alt", "Control"].includes(e.key)) return;
    if (e.key === "Escape") return p.close();
    const next = recorded(e);
    error.set(!allowed(next));
    candidate.set(allowed(next) ? next : undefined);
  }
  function apply() {
    const key = candidate(),
      other = conflict();
    if (key === undefined) return;
    const next = { ...p.value, [p.id]: key };
    if (other) next[other] = "";
    p.change(next);
    p.close();
  }
  return (
    <View class="p-4 gap-3" style={surface("panel")}>
      <Heading icon="Keyboard" text={title(p.id)} />
      <View
        role="button"
        focusable
        accessibilityLabel="Record shortcut"
        captureKeys="all"
        onKeyDown={capture}
        ref={(node) => {
          field = node;
        }}
        onPress={() => field?.focus()}
        class="rounded-lg items-center justify-center"
        style={{
          height: 68,
          backgroundColor: colors().sidebar,
          borderWidth: 1,
          borderColor: colors().accent,
        }}
      >
        <Label
          size="title"
          text={
            candidate() === undefined
              ? zh()
                ? "请按下新快捷键"
                : "Press a shortcut"
              : label(candidate()!)
          }
        />
      </View>
      <Label
        tone={error() || conflict() ? "modified" : "muted"}
        size="meta"
        text={
          error()
            ? windows
              ? zh()
                ? "保留或无效组合，请使用 Ctrl 或功能键。"
                : "Reserved or unsupported. Use Ctrl or a function key."
              : zh()
                ? "保留或无效组合，请使用 ⌘、⌃ 或功能键。"
                : "Reserved or unsupported. Use ⌘, ⌃ or a function key."
            : conflict()
              ? (zh() ? "替换会移除原绑定 · " : "Replaces shortcut for · ") + title(conflict()!)
              : zh()
                ? "Esc 取消录制，分配后自动保存。"
                : "Escape cancels recording. Assigning saves automatically."
        }
      />
      <View class="flex-row items-center gap-2" style={footer()}>
        <Button
          label="Clear"
          action={() => {
            candidate.set("");
            error.set(false);
          }}
        />
        <View class="flex-1" />
        <Button dialog label="Cancel" action={p.close} />
        <Button
          dialog
          label={conflict() ? "Replace shortcut" : "Assign"}
          primary
          disabled={candidate() === undefined}
          action={apply}
        />
      </View>
    </View>
  );
}

export function Shortcuts(p: Props) {
  const query = signal("");
  const edit = signal<{ id: Action; initial?: string } | null>(null);
  const visible = () =>
    ids.filter((id) =>
      [actions[id][1], actions[id][2], p.value[id], label(p.value[id]), t(actions[id][0])]
        .join(" ")
        .toLowerCase()
        .includes(query().trim().toLowerCase()),
    );
  const groups = () => [...new Set(visible().map((id) => actions[id][0]))];
  return (
    <If
      when={edit()}
      else={
        <View class="flex-1 gap-2">
          <InputGroup size="md">
            <Input
              accessibilityLabel="Search shortcuts"
              value={query()}
              onChange={(e) => query.set(e.value)}
              placeholder={zh() ? "搜索操作或快捷键…" : "Search actions or shortcuts…"}
            />
            <InputGroupAddon align="inlineEnd">
              <Label text={visible().length + " / " + ids.length} size="meta" tone="muted" />
            </InputGroupAddon>
          </InputGroup>
          <Scroll class="flex-1" style={{ marginRight: -20 }}>
            <View style={{ paddingRight: 20 }}>
              <If when={!visible().length}>
                <Label text={zh() ? "无匹配操作" : "No matching actions"} tone="muted" />
              </If>
              <Each of={groups()}>
                {(group) => (
                  <View class="pt-3 gap-1">
                    <Label text={t(group())} size="meta" bold tone="muted" />
                    <SettingsCard rows>
                      <Each of={visible().filter((id) => actions[id][0] === group())}>
                        {(id) => (
                          <View
                            class="flex-row items-center gap-2 border-b border-border last:border-b-0 py-1"
                            style={{ minHeight: 44 }}
                          >
                            <Label grow text={title(id())} />
                            <If when={p.value[id()] !== defaultKeys[id()]}>
                              <Button
                                label="Reset"
                                action={() => edit.set({ id: id(), initial: defaultKeys[id()] })}
                              />
                            </If>
                            <View
                              role="button"
                              focusable
                              accessibilityLabel={"Edit " + id()}
                              class="px-3 py-1 items-center rounded-md"
                              style={{
                                minWidth: 94,
                                backgroundColor: p.value[id()] ? undefined : colors().chip,
                              }}
                              onPress={() => edit.set({ id: id() })}
                            >
                              <If
                                when={!!p.value[id()]}
                                else={<Label text={label("")} tone="muted" />}
                              >
                                <ShortcutCaps
                                  binding={p.value[id()]}
                                  changed={p.value[id()] !== defaultKeys[id()]}
                                />
                              </If>
                            </View>
                          </View>
                        )}
                      </Each>
                    </SettingsCard>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
        </View>
      }
    >
      {(current) => (
        <Recorder
          id={current().id}
          initial={current().initial}
          value={p.value}
          change={p.change}
          close={() => edit.set(null)}
        />
      )}
    </If>
  );
}
