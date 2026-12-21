import { CommitPreview } from "./CommitPreview";
import { Hint } from "../ui/Controls";
import { t } from "../settings/i18n";
import { shortSha } from "../git/parse";
import { View, signal, effect } from "nsh";
import { Input, MenuButton } from "nsh/base";
import { colors } from "../design/theme";
import { fieldStyle, Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { previewSync, sync, type SyncAction, type SyncRequest } from "../git/sync";
import type { Workbench } from "./workbench";

export function SyncMenu(p:{w:Workbench}) {
  const w=p.w;
  function items() {
    const tracking=w.current()?.remote;
    const choices:{label:string;action:SyncAction;remote:string}[] = [];
    if (tracking && w.remotes().includes(tracking)) {
      choices.push({label:t("Push…"),action:"Push",remote:tracking});
      choices.push({label:t("Pull…"),action:"Pull",remote:tracking},
        {label:t("Pull with rebase…"),action:"Pull with rebase",remote:tracking});
    }
    for (const remote of w.remotes()) {
      if (w.current() && !tracking && !w.current()?.trackingRef)
        choices.push({label:"Publish to "+remote+"…",action:"Publish",remote});
      choices.push({label:"Fetch "+remote,action:"Fetch",remote},
        {label:"Fetch & prune "+remote+"…",action:"Fetch & prune",remote});
    }
    choices.push({label:t("Fetch all"),action:"Fetch all",remote:""});
    if (tracking && w.remotes().includes(tracking) && w.refs().some(r=>r.kind==="Remotes" && r.full===w.current()?.trackingRef))
      choices.push({label:t("Force push with lease…"),action:"Force push",remote:tracking});
    return choices.map(item=>({...item,id:JSON.stringify([item.action,item.remote])}));
  }
  const locked=()=>!!w.writing() || !!w.pending() || w.busy().includes("Changes") || !w.remotes().length;
  const buttons=[
    {label:"Fetch",icon:"Fetch"},
    {label:"Pull",icon:"ArrowDown"},
    {label:"Push",icon:"ArrowUp"},
  ] as const;
  return <Each of={buttons}>{button=>{
    const choices=()=>items().filter(({action})=>{
      if(action.startsWith("Fetch")) return button().label==="Fetch";
      if(action.startsWith("Pull")) return button().label==="Pull";
      return button().label==="Push";
    });
    const disabled=()=>locked() || !choices().length;
    return <MenuButton tooltip={<Hint label={button().label}/>} accessibilityLabel={button().label+" actions"} disabled={disabled()}
      items={choices().map(({id,label})=>({id,label}))} class="items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
      style={{width:28,height:30,opacity:disabled()?0.4:1}} onSelect={e=>{
        const option=choices().find(i=>i.id===e.id);
        if (!option || locked()) return;
        const tracking=option.action==="Publish"?"refs/remotes/"+option.remote+"/"+w.head():w.current()?.trackingRef;
        const req={...option,lease:w.refs().find(r=>r.full===tracking)?.sha,ref:w.current(),head:w.head(),sha:w.headSha()};
        if (req.action==="Fetch" || req.action==="Fetch all") run(w,req);
        else w.syncDialog.set({...req,autoStash:w.autoStash()});
      }}>
      <Icon name={button().icon} color={colors().ink}/>
    </MenuButton>;
  }}</Each>;
}

function run(w:Workbench,req:SyncRequest) {
  if (w.writing() || w.busy().includes("Changes")) return;
  w.syncDialog.set(null);
  const pull=req.action.startsWith("Pull");
  void w.write(req.action,async git => {
    const pushing=req.action==="Force push" || req.action==="Push" || req.action==="Publish";
    if (pushing) w.pushing.set(git);
    try { await sync(git,req); }
    catch (e) {
      if (pushing && String(e).includes("Cancelled")) throw Error("Push stopped. Verify remote status.");
      throw e;
    }
    if (pull) w.focusAfterWrite();
    if (pushing) w.focusAfterWrite(req.sha);
  },!pull);
}

export function SyncDialog(p:{w:Workbench}) {
  const w=p.w;
  const typed=signal("");
  const preview=signal<Awaited<ReturnType<typeof previewSync>>|null>(null);
  effect(()=>{
    const req=w.syncDialog();
    typed.set("");
    preview.set(null);
    if(!req || req.action.startsWith("Fetch")) return;
    void w.read("Sync preview",git=>previewSync(git,req.sha,req.lease),result=>preview.set(result));
    return ()=>w.cancel("Sync preview");
  });
  const target=()=>w.syncDialog()?.ref?.destination?.slice("refs/heads/".length) ?? "";
  return <If when={w.syncDialog()}>{req => <>
    <View class="absolute inset-0 bg-black/10" onPress={()=>w.syncDialog.set(null)}/>
    <View class="absolute self-center p-4 gap-3 rounded-xl shadow-lg"
      style={{top:52,width:460,maxHeight:"84%",backgroundColor:colors().canvas,borderColor:colors().line,borderWidth:1}}>
      <Label text={req().action+" · "+req().remote} bold size="title"/>
      <If when={!req().action.startsWith("Fetch")}>
        <If when={preview()} else={<Label text={w.errors()["Sync preview"] || t("Loading…")} tone="muted"/>}>{data=>
          <>
            <Label text={req().lease?t("Last fetched"):t("No tracking ref · latest local commits")} size="small" tone="muted"/>
            <Label text={t("Local only")+" · "+(data().counts[0] || req().head)} tone="accent" bold size="meta"/>
            <If when={data().tips.length}><CommitPreview rows={data().tips}/></If>
            <If when={data().outgoing.length}><CommitPreview rows={data().outgoing}/></If>
            <If when={req().lease}>
              <Label text={t(req().action==="Force push"?"Remote commits to replace":"Remote only")+" · "+data().counts[1]}
                tone={req().action==="Force push"?"negative":"modified"} bold size="meta"/>
              <If when={data().incoming.length}><CommitPreview rows={data().incoming}/></If>
            </If>
          </>
        }</If>
      </If>
      <If when={req().action==="Fetch & prune"}><Label text={t("Remove stale remote-tracking references.")} tone="modified"/></If>
      <If when={req().action==="Force push"}>
        <Label text={"Replace "+req().ref?.upstream+" with "+req().head} tone="negative" bold/>
        <Label text={shortSha(req().lease ?? "")+" → "+shortSha(req().sha)+" · Force with lease"} mono/>
        <Label text={"Type the remote branch name: "+target()} size="meta"/>
        <Input accessibilityLabel="Confirm remote branch" value={typed()} onChange={e=>typed.set(e.value)}
          style={fieldStyle()}/>
      </If>
      <If when={req().action==="Publish"}>
        <Label text={req().head+" → "+req().remote+"/"+req().head} tone="accent"/>
        <Label text={t("Set this remote branch as upstream.")} tone="muted"/>
      </If>
      <If when={req().action==="Push"}>
        <Label text={req().head+" → "+req().ref?.upstream} tone="accent"/>
      </If>
      <If when={req().action.startsWith("Pull")}>
        <Label text={req().ref?.upstream+" → "+req().head} tone="accent"/>
        <View class="flex-row"><Button label="Auto stash" icon={req().autoStash?"SquareCheck":"Square"}
          action={()=>w.syncDialog.set({...req(),autoStash:!req().autoStash})}/></View>
      </If>
      <View class="flex-row justify-end gap-2">
        <Button label="Cancel" action={()=>w.syncDialog.set(null)}/>
        <Button label={req().action} primary disabled={req().action==="Force push" && (!preview() || !target() || typed()!==target())}
          action={()=>{ typed.set(""); run(w,req()); }}/>
      </View>
    </View>
  </>}</If>;
}
