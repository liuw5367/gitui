import { cleanup, effect, signal, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Pty } from "zars-pty";
import { colors } from "../design/theme";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";

export function TerminalPanel(p: {
  root: string;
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
  function stop() {
    generation++;
    if (running) Pty.close();
    running = false;
  }
  cleanup(stop);
  effect(() => {
    if (!p.visible) {
      confirming.set(false);
      return;
    }
    const timer = setTimeout(() => terminal?.focus(), 0);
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
      Pty.start(p.root, size.cols, size.rows);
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
    <View class="flex-1" style={{ display: p.visible ? "flex" : "none" }}>
      <View class="flex-row items-center px-3 gap-2 h-8">
        <Label bold text={t("Terminal")} />
        <Label
          grow
          tone="muted"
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
                action={() => (running ? confirming.set(true) : p.close())}
              />
            </>
          }
        >
          <Button small label="Cancel" action={() => confirming.set(false)} />
          <Button small label="End Terminal" action={p.close} />
        </If>
      </View>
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
  );
}
