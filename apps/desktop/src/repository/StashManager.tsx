import { t } from "../settings/i18n";
import { EditorOptions } from "./EditorOptions";
import { cleanup, List, signal, Storage, View } from "nsh";
import { DiffView, Input } from "nsh/base";
import { colors } from "../design/theme";
import { Button, fieldStyle, Label } from "../ui/Controls";
import { FileTree } from "../ui/files/FileTree";
import type { Group } from "../ui/files/tree";
import { diffStyles } from "../ui/diff/display";
import { diff } from "../git/diff";
import type { Change } from "../git/parse";
import { changeStash, stashFiles, stashHistory } from "../git/stashHistory";
import { saveStash, type Stash } from "../git/stash";
import type { Workbench } from "./workbench";

export function StashManager(p:{w:Workbench}) {
  const w=p.w;
  const rows=signal<Stash[]>([]), selected=signal<Stash|null>(null);
  const groups=signal<Group[]>([]), file=signal<Change|null>(null);
  const preview=signal<{patch?:string;message?:string}>({});
  const name=signal(""), include=signal(false);
  const confirm=signal<"Apply"|"Pop"|"Drop"|"Save"|null>(null);
  function show(f:Change) {
    file.set(f);
    preview.set({});
    void w.read("Saved diff",git=>diff(git,f,f.revision!,w.diffOptions().context),data=>preview.set(data));
  }
  function select(row:Stash) {
    w.cancel("Saved diff");
    selected.set(row); confirm.set(null); groups.set([]); file.set(null); preview.set({});
    void w.read("Saved files",git=>stashFiles(git,row),data=>{
      groups.set(data);
      if (data.length) show(data[0].files[0]);
    });
  }
  void w.read("Stashes",stashHistory,data=>{rows.set(data);if(data.length) select(data.find(row=>row.oid===w.recoveryStash()?.oid) ?? data[0]);});
  cleanup(()=>{for(const key of ["Stashes","Saved files","Saved diff"]) w.cancel(key);});
  function execute() {
    const action=confirm(), row=selected(), message=name().trim(), extra=include();
    if (!action || w.writing() || w.busy().includes("Changes")) return;
    w.stashOpen.set(false);
    void w.write(action+" stash",async git=>{
      if (action==="Save") await saveStash(git,"Manual"+(message?" · "+message:""),extra);
      else if (row) await changeStash(git,row,action);
    });
  }
  function toggle() {
    w.autoStash.set(!w.autoStash());
    void Storage.setItem("stash.auto",String(w.autoStash())).catch(()=>w.errors.update(e=>({...e,Storage:"Cannot save auto stash preference"})));
  }
  return <View class="absolute inset-0 p-4 bg-black/10">
    <View class="flex-1 rounded-xl shadow-lg gap-2 p-3" style={{backgroundColor:colors().canvas}}>
      <View class="flex-row items-center gap-2">
        <Label text={t("Stashes")} bold size="title" grow/>
        <EditorOptions w={w}/>
        <Button label="Auto stash by default" icon={w.autoStash()?"SquareCheck":"Square"} action={toggle}/>
        <Button compact icon="X" label="Close stashes" action={()=>w.stashOpen.set(false)}/>
      </View>
      <View class="flex-row items-center gap-2">
        <Input class="flex-1" accessibilityLabel="Stash name" placeholder={t("Stash name")} value={name()} onChange={e=>name.set(e.value)} style={fieldStyle()}/>
        <Button label="Include untracked" icon={include()?"SquareCheck":"Square"} action={()=>include.set(!include())}/>
        <Button label="Save stash" disabled={!w.files().some(f=>include() || f.source!=="untracked")} action={()=>confirm.set("Save")}/>
      </View>
      <View class="flex-row gap-2 flex-1">
        <View class="gap-1" style={{width:256}}>
          <List class="flex-1" each={rows()} estimatedItemSize={32} keyExtractor={r=>String(r.index)}>
            {row=><View role="button" accessibilityLabel={"Stash "+row().index} onPress={()=>select(row())}
              class="h-8 px-2 rounded-md justify-center" style={{backgroundColor:row().index===selected()?.index?colors().selected:colors().sidebar}}>
              <Label text={"@{"+row().index+"}  "+row().title} size="meta"/>
            </View>}
          </List>
          <View class="flex-1"><FileTree groups={groups()} current={file()} select={show} empty={w.errors()["Saved files"] || "No files"}/></View>
        </View>
        <View class="flex-1 gap-2">
          <Label text={file()?.path ?? w.errors().Stashes ?? "Select a stash"} bold/>
          <If when={preview().patch} else={<Label text={w.errors()["Saved diff"] || preview().message || "No preview"} tone="muted"/>}>
            <DiffView class="flex-1" patch={preview().patch} styles={diffStyles()} language={file()?.path}
              layout={w.diffOptions().mode==="Split"?"split":"unified"} lineNumbers={w.diffOptions().numbers}
              fontFamily={w.diffOptions().family} fontSize={w.diffOptions().size} lineHeight={w.diffOptions().size+w.diffOptions().spacing}
              inline={w.diffOptions().inline} softWrap={w.diffOptions().wrap} highlighting={w.diffOptions().syntax}/>
          </If>
        </View>
      </View>
      <View class="flex-row items-center gap-2">
        <If when={confirm()} else={<>
          <Label grow text={selected()?.title ?? "No stashes"} size="meta"/>
          <Each of={["Apply","Pop","Drop"] as const}>{action=>
            <Button label={action()} disabled={!selected() || action()!=="Drop" && w.files().some(f=>f.source!=="untracked")} action={()=>confirm.set(action())}/>
          }</Each>
        </>}>{action=><>
          <Label grow tone="negative" text={action()==="Save"?"Stash all tracked edits"+(include()?" and untracked files?":"?"):
            action()+" stash@{"+selected()?.index+"} · "+selected()?.oid.slice(0,8)+(action()==="Drop"?" permanently?":"?")}/>
          <Button label="Cancel" action={()=>confirm.set(null)}/>
          <Button label={"Confirm "+action()} primary action={execute}/>
        </>}</If>
      </View>
    </View>
  </View>;
}
