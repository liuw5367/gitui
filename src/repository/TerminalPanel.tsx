import { MenuTrigger } from "../ui/MenuTrigger";
import { windows } from "../platform";
import * as Storage from "../settings/storage";
import { cleanup, effect, signal, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Pty } from "zars-pty";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { BottomPanelHeader } from "./BottomPanelHeader";

export function TerminalPanel(p: {
  root: string;
  bind?: (control: { focus: () => void; restart: () => void; running: () => boolean }) => void;
  refresh?: () => void;
  visible: boolean;
  maximized: boolean;
  resize: () => void;
  close: () => void;
}) {
  let terminal: TerminalRef | undefined;
  let generation = 0,
    running = false;
  let size = { cols: 80, rows: 24 };
  const status = signal("");
  const confirming = signal(false);
  const shells = Pty.shells();
  const shell = signal(shells[0]);
  const nextShell = signal("");
  const ready = signal(!windows);
  let closed = false;
  let poll: number | undefined;
  if (windows)
    void Storage.getItem("terminal.shell")
      .then((value) => {
        if (value && shells.includes(value)) shell.set(value);
      })
      .catch(() => {})
      .finally(() => {
        if (!closed) ready.set(true);
      });
  function switchShell() {
    const next = nextShell();
    if (!next) return p.close();
    stop();
    shell.set(next);
    nextShell.set("");
    confirming.set(false);
    void Storage.setItem("terminal.shell", next).catch(() => {});
    void start();
  }
  function stop() {
    clearTimeout(poll);
    generation++;
    if (running) Pty.close();
    running = false;
  }
  p.bind?.({
    focus: () => terminal?.focus(),
    running: () => running,
    restart: () => {
      stop();
      confirming.set(false);
      if (ready()) void start();
    },
  });
  cleanup(() => {
    closed = true;
    stop();
  });
  effect(() => {
    const visible = p.visible;
    const timer = setTimeout(() => {
      if (visible) terminal?.focus();
      else confirming.set(false);
    }, 0);
    return () => clearTimeout(timer);
  });
  function fail(error: unknown) {
    stop();
    status.set(String(error));
  }
  async function start() {
    const current = ++generation;
    status.set("");
    terminal?.reset();
    try {
      Pty.start(p.root, shell(), size.cols, size.rows);
      if (windows) {
        const check = () => {
          if (current !== generation) return;
          if (Pty.exited()) {
            status.set(t("Shell exited"));
            stop();
            confirming.set(false);
          } else poll = setTimeout(check, 350);
        };
        poll = setTimeout(check, 350);
      }
      running = true;
      terminal?.focus();
      // 旧会话的异步读取可能迟于新会话返回。
      while (current === generation) {
        const text = await Pty.read();
        if (current !== generation) return;
        if (text == null) break;
        terminal?.write(text);
      }
      status.set(t("Shell exited"));
    } catch (error) {
      if (current === generation) status.set(String(error));
    } finally {
      if (current === generation) {
        stop();
        confirming.set(false);
      }
    }
  }
  return (
    <View
      onFocusOut={() => p.refresh?.()}
      class="flex-col flex-1"
      style={{ display: p.visible ? "flex" : "none" }}
    >
      <BottomPanelHeader>
        <Label bold size="meta" text={t("Terminal")} />
        <If when={windows} else={<Label tone="muted" size="meta" text={shell()} />}>
          <MenuTrigger
            small
            accessibilityLabel="Shell"
            text={shell()}
            disabled={!ready() || confirming()}
            items={shells.map((id) => ({ id, label: id, checked: shell() === id }))}
            onSelect={(e) => {
              if (e.id === shell()) return;
              nextShell.set(e.id);
              if (running) confirming.set(true);
              else switchShell();
            }}
          />
        </If>
        <Label
          grow
          tone="muted"
          size="meta"
          text={confirming() ? t("End this terminal and its tasks?") : status() || p.root}
        />
        <If
          when={confirming()}
          else={
            <>
              <If when={!!status()}>
                <Button small label="Restart" action={() => void start()} />
              </If>
              <Button
                compact
                label="Clear"
                icon="Trash2"
                action={() => {
                  terminal?.reset();
                  terminal?.focus();
                }}
              />
              <Button
                compact
                label={p.maximized ? "Restore Terminal" : "Maximize Terminal"}
                icon={p.maximized ? "Minimize2" : "Maximize2"}
                action={p.resize}
              />
              <Button
                compact
                label="Close Terminal"
                icon="X"
                action={() => (running ? (nextShell.set(""), confirming.set(true)) : p.close())}
              />
            </>
          }
        >
          <Button small label="Cancel" action={() => confirming.set(false)} />
          <Button
            small
            tone="negative"
            label={nextShell() ? "Switch Shell" : "End Terminal"}
            action={switchShell}
          />
        </If>
      </BottomPanelHeader>
      <If when={ready()}>
        <View
          testID="terminal-content"
          class="flex-col flex-1"
          style={{ minHeight: 0, paddingLeft: 8, paddingTop: 6, paddingBottom: 6 }}
        >
          <View testID="terminal-viewport" class="flex-col flex-1" style={{ minHeight: 0 }}>
            <Terminal
              class="flex-1"
              accessibilityLabel="Terminal input"
              ref={(node) => {
                terminal = node;
              }}
              palette={{ foreground: colors().ink, background: colors().canvas }}
              onData={(e) => {
                try {
                  if (running) Pty.write(e.data);
                } catch (error) {
                  fail(error);
                }
              }}
              onResize={({ cols, rows }) => {
                if (!p.visible || cols < 1 || rows < 1) return;
                size = { cols, rows };
                try {
                  if (running) Pty.resize(cols, rows);
                  else if (!status()) void start();
                } catch (error) {
                  fail(error);
                }
              }}
            />
          </View>
        </View>
      </If>
    </View>
  );
}
