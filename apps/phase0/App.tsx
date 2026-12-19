import { Clipboard, keymap, LayoutAnimation, mount, windowSize, signal, Text, View } from "nsh";
import { createParts } from "nsh-ui-sdk";
import { tabs } from "nsh-ui-sdk/primitives";
import { probe } from "./probe";

const Tabs = createParts(tabs);

function App() {
  const active = signal<string | null>("git");
  const selection = signal("");
  // 此探针只有一个可选区域；正式应用还需按焦点区分输入框与内容区。
  keymap.bind("mod+c", () => {
    if (active() === "copy" && selection()) void Clipboard.writeText(selection());
  });
  const motion = signal("Ready");
  const report = signal("Running");
  probe().then(text => report.set(text), error => report.set("FAIL " + String(error)));
  return (
    <View class="flex-1 p-8 gap-4 bg-background">
      <Text>{windowSize().width} × {windowSize().height}</Text>
      <Text>{motion()}</Text>
      <Tabs.Root accessibilityLabel="Probe" value={active()} onValueChange={v => {
          LayoutAnimation.easeInEaseOut(() => motion.set("Animated"));
          active.set(v);
        }}>
        <Tabs.List class="flex-row gap-4">
          <Tabs.Tab value="git" label="Git"><Text>Git</Text></Tabs.Tab>
          <Tabs.Tab value="copy" label="Copy"><Text>Copy</Text></Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="git"><Text class="select-text text-foreground">{report()}</Text></Tabs.Panel>
        <Tabs.Panel value="copy">
          <View selectable class="self-start" onSelectionChange={e => selection.set(e.text)}>
            <Text>Selectable text 1234567890</Text>
            <Text>第二段文字 ABCDEFGHIJ</Text>
          </View>
          <Text>Range {selection()}</Text>
          <View role="button" class="transition-opacity active:opacity-50"
            onPress={() => Clipboard.writeText("GitUI 复制")}>
            <Text>Copy sample</Text>
          </View>
        </Tabs.Panel>
      </Tabs.Root>
    </View>
  );
}

mount(App);
