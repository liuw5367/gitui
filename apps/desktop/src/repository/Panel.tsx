import { View } from "nsh";
import { colors, layout } from "../design/theme";
import { Label } from "../ui/Controls";
import { FileTree } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

export function Panel(p: { w: Workbench }) {
  const w = p.w;
  return <View class="px-3 py-3 gap-2" style={{ width: layout.sidebar, backgroundColor: colors().sidebar,
    borderRightWidth: 1, borderColor: colors().line }}>
    <Label text="Changes" bold />
    <FileTree groups={w.groups()} root={w.repo.root} current={w.active()} select={f => w.showFile(f)}
      empty={w.busy().includes("Changes") ? "Loading changes…" : w.errors().Changes || "Working tree clean"} />
  </View>;
}
