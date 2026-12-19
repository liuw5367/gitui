import { Icon } from "./src/ui/Icon";
import { Tabs } from "./src/ui/Tabs";
import { mount, Text, View } from "nsh";

function App() {
  return <View class="flex-1 items-center justify-center bg-background">
    <Icon name="GitBranch" />
    <Tabs.Root value="git"><Tabs.List><Tabs.Tab label="GitUI" value="git"><Text>GitUI</Text></Tabs.Tab></Tabs.List></Tabs.Root>
  </View>;
}

mount(App);
