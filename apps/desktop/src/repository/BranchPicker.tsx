import { Hint } from "../ui/Controls";
import { t } from "../settings/i18n";
import { Scroll, List, signal, View } from "nsh";
import { options, context } from "./BranchMenu";
import { Input, MenuButton } from "nsh/base";
import { colors, layout } from "../design/theme";
import { fieldStyle, Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { ShortSha } from "../ui/Sha";
import { shortSha } from "../git/parse";
import { branchAction, type Action, type Request } from "../git/branches";
import type { Workbench } from "./workbench";

export function BranchPicker(p:{w:Workbench}) {
  const w = p.w;
  const query = signal("");
  const matches=()=>w.refs().filter(r=>r.kind!=="Tags" && r.name.toLowerCase().includes(query().trim().toLowerCase()));
  return <View class="flex-1 gap-2">
    <View class="flex-row items-center">
      <Label text={t("Switch branch")} bold size="title" grow/>
      <Button label="New branch" icon="Plus" disabled={!w.headSha()} action={()=>w.request("Create",
        {kind:"Commit",name:w.head(),sha:w.headSha(),current:false})}/>
    </View>
    <Input accessibilityLabel="Find branch" placeholder={t("Local and remote branches")} value={query()} onChange={e=>query.set(e.value)}
      style={fieldStyle()}/>
    <If when={!matches().length}><Label tone="muted" text={t("No results")}/></If>
    <List class="flex-1" estimatedItemSize={layout.field} keyExtractor={r=>r.full}
      each={matches()}>
      {r => <View class="flex-row items-center" onContextMenu={e=>context(w,r(),e)}>
        <View role="button" accessibilityLabel={"Switch to "+r().name}
        class="flex-1 flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
        style={{height:layout.field,backgroundColor:r().current?colors().selected:undefined}} onPress={() => {
          if (r().current) return w.dialog.set(null);
          w.request(r().kind==="Local"?"Switch":"Track",r());
        }}>
        <Icon name={r().current?"Check":"GitBranch"} size={14} color={colors().accent}/>
        <Label text={r().name} grow bold={r().current}/>
        <Label text={t(r().kind)} tone="muted" size="small"/>
        <ShortSha value={r().sha}/>
        </View>
        <MenuButton tooltip={<Hint label="Branch actions"/>} accessibilityLabel={"Actions "+r().name} items={options(r())}
          style={{width:30,height:30}} class="items-center justify-center" onSelect={e=>w.request(e.id as Action,r())}>
          <Icon name="Ellipsis" color={colors().muted}/>
        </MenuButton>
      </View>}
    </List>
  </View>;
}

function Confirm(p:{w:Workbench;request:Request}) {
  const w = p.w;
  const req = p.request;
  const parent = signal(0);
  const merge = req.commits?.find(c=>c.parents.length>1);
  const stash = signal(w.autoStash());
  const input = ["Track","Create","Rename"].includes(req.action);
  const name = signal(req.action==="Track"?req.target.name.split("/").slice(1).join("/"):"");
  function execute() {
    if (w.writing() || w.busy().includes("Changes")) return;
    w.dialog.set(null);
    void w.write(req.action,async git => {
      await branchAction(git,{...req,mainline:parent()},name().trim(),stash());
      w.resetNavigation();
    });
  }
  return <View class="gap-3">
    <Label text={t(req.action)+" · "+req.head} bold size="title"/>
    <If when={req.action==="Cherry-pick"} else={<Label text={req.target.name+"  "+shortSha(req.target.sha)} tone="accent" />}>
      <Label text={"Apply "+req.commits?.length+" commits in this order"} tone="muted"/>
      <If when={merge}>{m =>
        <If when={req.commits?.length===1} else={<Label text={t("Select merge commits separately.")} tone="negative"/>}>
          <MenuButton accessibilityLabel="Choose mainline" items={m().parents.map((id,i)=>({id:String(i+1),label:"Parent "+(i+1)+" · "+shortSha(id),checked:parent()===i+1}))}
            onSelect={e=>parent.set(Number(e.id))}>
            <Label text={parent()?"Mainline · "+shortSha(m().parents[parent()-1]):"Choose mainline parent…"} tone="accent"/>
          </MenuButton>
        </If>
      }</If>
      <Scroll style={{maxHeight:160}}>
        <Each of={req.commits ?? []}>{c => <Label text={shortSha(c().sha)+"  "+c().title} size="meta"/>}</Each>
      </Scroll>
    </If>
    <If when={req.action==="Merge" || req.action==="Rebase"}>
      <Label text={req.action==="Merge" ? "Merge selected revision into "+req.head : "Replay "+req.head+" onto selected revision"} tone="modified"/>
    </If>
    <If when={!["Rename","Delete"].includes(req.action)}>
      <Button label="Auto stash" icon={stash()?"SquareCheck":"Square"} action={()=>stash.set(!stash())}/>
    </If>
    <If when={req.action==="Detach"}><Label text={t("Detached HEAD · create a branch to keep new commits.")} tone="modified" size="meta"/></If>
    <If when={req.action==="Delete"}><Label text={t("Delete this merged local branch?")} tone="negative"/></If>
    <If when={req.action==="Create"}><Label text={t("Create and switch to a new local branch.")} tone="muted"/></If>
    <If when={input}>
      <Input accessibilityLabel="Branch name" placeholder={t("New branch name")} value={name()} onChange={e=>name.set(e.value)}
        style={fieldStyle()} />
    </If>
    <View class="flex-row justify-end">
      <Button label="Cancel" action={() => w.dialog.set(null)}/>
      <Button primary label={req.action} disabled={(req.action==="Cherry-pick" && !!merge && !parent()) || (input && !name().trim()) || !!w.writing() || w.busy().includes("Changes")} action={execute}/>
    </View>
  </View>;
}

export function BranchDialog(p:{w:Workbench;left:number}) {
  const w = p.w;
  return <If when={w.dialog()}>{value => <>
    <View class="absolute inset-0" style={{backgroundColor:value()==="picker"?undefined:"#00000018"}} onPress={() => w.dialog.set(null)}/>
    <View class="absolute self-center p-4 rounded-xl shadow-lg"
      style={{top:value()==="picker"?layout.toolbar:52,left:value()==="picker"?p.left:undefined,width:428,height:value()==="picker"?Math.min(360,56+layout.button+layout.field*(1+Math.max(2,w.refs().filter(r=>r.kind!=="Tags").length))):undefined,backgroundColor:colors().canvas,borderColor:colors().line,borderWidth:1}}>
      <If when={value()==="picker"}><BranchPicker w={w}/></If>
      <If when={typeof value()==="object"}><Confirm w={w} request={value() as Request}/></If>
    </View>
  </>}</If>;
}
