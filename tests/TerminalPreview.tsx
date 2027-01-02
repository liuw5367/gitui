import { mount, signal, View } from "nsh";
import { TerminalPanel } from "../src/repository/TerminalPanel";
import { Button } from "../src/ui/Controls";
mount(() => {
  const visible = signal(true),
    open = signal(true),
    max = signal(false);
  return (
    <View class="flex-1">
      <Button label="Toggle panel" action={() => visible.set(!visible())} />
      <If when={open()}>
        <TerminalPanel
          root="/private/tmp"
          visible={visible()}
          maximized={max()}
          resize={() => max.set(!max())}
          close={() => open.set(false)}
        />
      </If>
    </View>
  );
});
