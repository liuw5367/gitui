import { mount, signal, View } from "nsh";
import { DraftPrompt } from "../src/repository/DraftPrompt";
import { Workbench } from "../src/repository/workbench";
import { Button, Label } from "../src/ui/Controls";

mount(() => {
  const w = new Workbench({ root: "/tmp/draft-preview", name: "test", version: "" });
  const open = signal(true);
  const result = signal("");
  const path = "file.txt";
  w.fileDrafts.set(path, {
    original: { path, text: "old", mode: "100644", pathHeader: "b/file.txt" },
    text: "new",
  });
  // 模拟延迟失败，测试期间不执行真实 Git 或文件写入。
  w.write = async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 3500));
    throw Error("Fixture save failed");
  };
  return (
    <View class="flex-1 p-4 gap-2">
      <Button label="Open guard" action={() => open.set(true)} />
      <Label text={result()} />
      <If when={open()}>
        <DraftPrompt
          w={w}
          paths={[path]}
          message="Save changes before closing?"
          cancel={() => {
            result.set(w.fileDrafts.has(path) ? "Cancelled with draft" : "Draft lost");
            open.set(false);
          }}
          proceed={() => {
            result.set("Proceeded");
            open.set(false);
          }}
        />
      </If>
    </View>
  );
});
