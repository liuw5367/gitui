import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";
import { FileTree } from "../src/ui/files/FileTree";
import { status } from "../src/git/parse";
import { Button } from "../src/ui/Controls";

// 模拟工作台刷新：数据替换、resetKey 依赖的信号变化，但键值本身不变。
function App() {
  const version = signal(0);
  const files = signal(status(" M src/deep/leaf.ts\0"));
  function refresh() {
    version.update((value) => value + 1);
    files.set(status(" M src/deep/leaf.ts\0"));
  }
  return (
    <Window id="main" title="File tree" defaultSize={{ width: 600, height: 500 }}>
      <View class="flex-1 p-3" style={{ flexDirection: "column" }}>
        <Button label="Refresh changes" action={refresh} />
        <FileTree
          groups={[{ title: "Changes", files: files() }]}
          select={() => {}}
          resetKey={version() >= 0 ? "work" : "hidden"}
        />
      </View>
    </Window>
  );
}

mount(App);
