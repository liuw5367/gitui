import { FileActions, ConfirmDiscard } from "./FileActions";
import { ListManager } from "./ListManager";
import { Draft } from "./Draft";
import { Details } from "./Details";
import { Branches } from "./Branches";
import { signal, View } from "nsh";
import { colors, layout } from "../design/theme";
import { Label, Button, Segments } from "../ui/Controls";
import { FileTree } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

export function Panel(p: { w: Workbench }) {
  const manage = signal(false);
  const w = p.w;
  return <View class="px-3 py-3 gap-2" style={{ width: layout.sidebar, backgroundColor: colors().sidebar,
    borderRightWidth: 1, borderColor: colors().line }}>
    <Segments label="Workspace" options={["Changes","Branches","Commit"]} value={w.tab()}
      change={v => w.showTab(v)} disabled={w.selected() ? undefined : "Commit"} />
    <If when={w.tab() === "Commit"}><Details w={w} /></If>
    <If when={w.tab() === "Branches"}><Branches w={w} /></If>
    <If when={w.tab() === "Changes"}>
    <ConfirmDiscard w={w} />
    <If when={!w.discard().length}>
    <View class="flex-row items-center">
      <Label text={w.lists().staging ? "Git Staging Area" : "Changelists"} bold grow />
      <FileActions w={w} />
      <Button compact icon={manage() ? "X" : "Settings2"} label="Manage lists" disabled={!!w.writing()} action={() => manage.set(!manage())} />
      <Button icon="Layers" label={w.lists().staging ? "Changelists" : "Staging"}
        action={() => w.setMode(!w.lists().staging)} />
    </View>
    <If when={manage()}><ListManager w={w} close={() => manage.set(false)} /></If>
    <If when={!manage()}>
    <FileTree checked={w.checked()} check={ids => { if (!w.writing()) w.checked.set(ids); }} groups={w.groups()} root={w.repo.root} current={w.active()} select={f => w.showFile(f)}
      empty={w.busy().includes("Changes") ? "Loading changes…" : w.errors().Changes || "Working tree clean"} />
    <Each of={[w.lists().active]}>{id => <Draft w={w} group={id()} />}</Each>
    </If>
    </If>
    </If>
  </View>;
}
