import { mount, View } from "nsh";
import type { Git } from "../src/git/executor";
import { FileDialog } from "../src/repository/WorkingFileActions";
import { Workbench } from "../src/repository/workbench";
import { Button } from "../src/ui/Controls";

mount(() => {
  const w = new Workbench({ root: "/tmp/file-dialog-preview", name: "test", version: "" });
  let fail = false;
  // 只模拟文件状态读取，测试不访问或修改磁盘。
  w.read = async (_key, load, apply) => {
    const git = {
      fileStamp: async () => {
        if (fail) throw Error("Fixture read failed");
        return "fixture stamp";
      },
    } as unknown as Git;
    apply(await load(git));
  };
  return (
    <View class="flex-1 p-4 gap-2">
      <Button
        label="Rename fixture"
        action={() => {
          fail = false;
          w.fileRequest.set({ action: "Rename…", path: "file.txt", folder: false });
        }}
      />
      <Button
        label="Rename unreadable fixture"
        action={() => {
          fail = true;
          w.fileRequest.set({ action: "Rename…", path: "file.txt", folder: false });
        }}
      />
      <Button
        label="Trash unreadable fixture"
        action={() => {
          fail = true;
          w.fileRequest.set({ action: "Move to Trash…", path: "file.txt", folder: false });
        }}
      />
      <If when={w.fileRequest()}>
        {(request) => <FileDialog w={w} request={request()} guard={() => {}} />}
      </If>
    </View>
  );
});
