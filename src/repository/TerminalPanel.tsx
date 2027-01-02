import { cleanup, signal, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Pty } from "zars-pty";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";

export function TerminalPanel(p: { root: string; close: () => void }) {
  let terminal: TerminalRef | undefined;
  let running = false;
  const status = signal("");
  function stop() {
    running = false;
    Pty.close();
  }
  cleanup(stop);
  async function start(cols: number, rows: number) {
    try {
      Pty.start(p.root, cols, rows);
      running = true;
      terminal?.focus();
      while (running) {
        const text = await Pty.read();
        if (!running) return;
        if (text == null) break;
        terminal?.write(text);
      }
      status.set("Shell exited");
    } catch (error) {
      status.set(String(error));
    } finally {
      if (running) stop();
    }
  }
  return (
    <View class="flex-1">
      <View class="flex-row items-center px-3 gap-2 h-8">
        <Label bold text="Terminal" />
        <Label grow tone="muted" text={status() || p.root} />
        <Button compact label="Close Terminal" icon="X" action={p.close} />
      </View>
      <Terminal
        class="flex-1"
        accessibilityLabel="Terminal input"
        ref={(node) => {
          terminal = node;
        }}
        palette={{ foreground: colors().ink, background: colors().canvas }}
        onData={(e) => {
          if (running) Pty.write(e.data);
        }}
        onResize={({ cols, rows }) => {
          if (cols < 1 || rows < 1) return;
          if (running) Pty.resize(cols, rows);
          else if (!status()) void start(cols, rows);
        }}
      />
    </View>
  );
}
