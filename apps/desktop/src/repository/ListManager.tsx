import { t } from "../settings/i18n";
import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { fieldStyle, Button, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function ListManager(p: { w: Workbench; gutter:number; close: () => void }) {
  const w = p.w;
  const name = signal("");
  const id = signal(w.lists().active);
  const valid = () => name().trim() && !["Conflicts","Unversioned Files",...w.lists().lists.map(l => l.title)]
    .some(t => t.toLowerCase() === name().trim().toLowerCase());
  const paths = () => w.checked().size ? w.included().map(f => f.path) : w.active() ? [w.active()!.path] : [];
  function change(action: string) {
    const state = w.lists();
    const title = name().trim();
    if (action === "Create" || action === "Rename") {
      if (!valid()) return;
      if (action === "Create") {
        id.set(String(Date.now()));
        w.updateLists({...state, lists:[...state.lists,{id:id(),title}]});
      } else w.updateLists({...state, lists:state.lists.map(l => l.id === id() ? {...l,title} : l)});
      name.set("");
      return;
    }
    // 改变活动组时固定所有已有路径，只有新改动自动进入活动组。
    const owners = new Map(state.assignments);
    for (const f of w.files()) if (f.source !== "untracked" && !owners.has(f.path)) owners.set(f.path,"default");
    if (action === "Move") { w.moveFiles(paths(),id()); p.close(); return; }
    if (action === "Delete" && id() !== "default") {
      for (const [path,owner] of owners) if (owner === id()) owners.set(path,"default");
      w.updateLists({...state, assignments:[...owners], lists:state.lists.filter(l => l.id !== id()),
        active:state.active === id() ? "default" : state.active});
    } else w.updateLists({...state, assignments:[...owners], active:action === "Activate" ? id() : state.active});
    p.close();
  }
  return <Scroll class="flex-1" style={{marginRight:-p.gutter}}>
    <View style={{paddingRight:p.gutter}}>
    <Each of={w.lists().lists}>{item => <View role="button" onPress={() => id.set(item().id)}
      class="flex-row items-center p-2" style={{backgroundColor:item().id === id() ? colors().selected : undefined}}>
      <Label grow text={item().id==="default" && item().title==="Default Changelist"?t(item().title):item().title} /><If when={w.lists().active === item().id}><Label text={t("Active")} tone="accent" /></If>
    </View>}</Each>
    <Input accessibilityLabel="List name" placeholder={t("New name")} value={name()} onChange={e => name.set(e.value)}
      style={fieldStyle("canvas")} />
    <View class="flex-row">
      <Button label="Create" disabled={!valid()} action={() => change("Create")} />
      <Button label="Rename" disabled={!valid()} action={() => change("Rename")} />
      <Button label="Delete" disabled={id()==="default"} action={() => change("Delete")} />
    </View>
    <Button label="Set active" action={() => change("Activate")} />
    <Button label={w.checked().size ? "Move checked here" : "Move selected here"} disabled={!paths().length || w.active()?.source==="conflict"} action={() => change("Move")} />
    <Label text={t("Deleting a list returns files to Default.")} size="small" tone="muted" />
    </View>
  </Scroll>;
}
