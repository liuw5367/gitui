import { mount, signal, Storage } from "nsh";
import { useTestStorage } from "../src/settings/storage";
import { Workspace } from "../src/repository/Workspace";
import { Workbench } from "../src/repository/workbench";

useTestStorage(Storage);
function repository(root: string) {
  const w = new Workbench({ root, name: root, version: "" });
  w.refresh = () => {};
  w.head.set("main");
  w.headSha.set("a".repeat(40));
  return w;
}
mount(() => {
  const active = signal(repository("/private/tmp"));
  return (
    <Workspace
      w={active()}
      settings={() => {}}
      picking={false}
      openLinked={() => {}}
      onWriting={() => {}}
      switcher={() =>
        active.set(repository(active().repo.root === "/private/tmp" ? "/private" : "/private/tmp"))
      }
    />
  );
});
