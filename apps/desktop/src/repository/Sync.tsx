import { View } from "nsh";
import { MenuButton } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { sync, type SyncAction, type SyncRequest } from "../git/sync";
import type { Workbench } from "./workbench";

export function SyncMenu(p:{w:Workbench}) {
  const w=p.w;
  function items() {
    const choices:{label:string;action:SyncAction;remote:string}[] = [];
    for (const remote of w.remotes()) {
      choices.push({label:"Fetch "+remote,action:"Fetch",remote},
        {label:"Fetch & prune "+remote+"…",action:"Fetch & prune",remote});
    }
    choices.push({label:"Fetch all",action:"Fetch all",remote:""});
    return choices.map(item=>({...item,id:JSON.stringify([item.action,item.remote])}));
  }
  return <MenuButton accessibilityLabel="Sync" disabled={!!w.writing() || !w.remotes().length}
    items={items().map(({id,label})=>({id,label}))} class="items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
    style={{width:28,height:30,opacity:w.remotes().length?1:0.4}} onSelect={e=>{
      const option=items().find(i=>i.id===e.id);
      if (!option) return;
      const req={...option,ref:w.current(),head:w.head(),sha:w.headSha()};
      if (req.action==="Fetch" || req.action==="Fetch all") run(w,req);
      else w.syncDialog.set(req);
    }}>
    <Icon name="ArrowDown" color={colors().ink}/>
  </MenuButton>;
}

function run(w:Workbench,req:SyncRequest) {
  if (w.writing() || w.busy().includes("Changes")) return;
  w.syncDialog.set(null);
  void w.write(req.action,async git => { await sync(git,req); },true);
}

export function SyncDialog(p:{w:Workbench}) {
  const w=p.w;
  return <If when={w.syncDialog()}>{req => <>
    <View class="absolute inset-0 bg-black/10" onPress={()=>w.syncDialog.set(null)}/>
    <View class="absolute self-center p-4 gap-3 rounded-xl shadow-lg"
      style={{top:52,width:420,backgroundColor:colors().canvas,borderColor:colors().line,borderWidth:1}}>
      <Label text={req().action+" · "+req().remote} bold size="title"/>
      <Label text="Remove stale remote-tracking references." tone="modified"/>
      <View class="flex-row justify-end">
        <Button label="Cancel" action={()=>w.syncDialog.set(null)}/>
        <Button label={req().action} primary action={()=>run(w,req())}/>
      </View>
    </View>
  </>}</If>;
}
