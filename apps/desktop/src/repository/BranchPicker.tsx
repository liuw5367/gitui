import { List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { shortSha } from "../git/parse";
import { branchAction, type Request } from "../git/branches";
import type { Workbench } from "./workbench";

export function BranchPicker(p:{w:Workbench}) {
  const w = p.w;
  const query = signal("");
  return <View class="flex-1 gap-2">
    <Label text="Switch branch" bold size="title" />
    <Input accessibilityLabel="Find branch" placeholder="Local and remote branches" value={query()} onChange={e=>query.set(e.value)}
      style={{height:30,color:colors().ink,fontSize:type.body}}/>
    <List class="flex-1" estimatedItemSize={32} keyExtractor={r=>r.full}
      each={w.refs().filter(r=>r.kind!=="Tags" && r.name.toLowerCase().includes(query().toLowerCase()))}>
      {r => <View role="button" accessibilityLabel={"Switch to "+r().name}
        class="flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
        style={{height:32}} onPress={() => {
          if (r().current) return w.dialog.set(null);
          w.request(r().kind==="Local"?"Switch":"Track",r());
        }}>
        <Icon name={r().current?"Check":"GitBranch"} size={14} color={colors().accent}/>
        <Label text={r().name} grow bold={r().current}/>
        <Label text={r().kind} tone="muted" size="small"/>
        <Label text={shortSha(r().sha)} mono size="small" tone="accent"/>
      </View>}
    </List>
  </View>;
}

function Confirm(p:{w:Workbench;request:Request}) {
  const w = p.w;
  const req = p.request;
  const name = signal(req.action==="Track"?req.target.name.split("/").slice(1).join("/"):"");
  function execute() {
    if (w.writing() || w.busy().includes("Changes")) return;
    w.dialog.set(null);
    void w.write(req.action,async git => {
      await branchAction(git,req,name().trim());
      w.resetNavigation();
    });
  }
  return <View class="gap-3">
    <Label text={req.action+" · "+req.head} bold size="title"/>
    <Label text={req.target.name+"  "+shortSha(req.target.sha)} tone="accent" />
    <If when={req.action==="Track"}>
      <Input accessibilityLabel="Branch name" value={name()} onChange={e=>name.set(e.value)}
        style={{height:32,color:colors().ink,backgroundColor:colors().sidebar,paddingHorizontal:6}} />
    </If>
    <View class="flex-row justify-end">
      <Button label="Cancel" action={() => w.dialog.set(null)}/>
      <Button primary label={req.action} disabled={!!w.writing() || w.busy().includes("Changes")} action={execute}/>
    </View>
  </View>;
}

export function BranchDialog(p:{w:Workbench}) {
  const w = p.w;
  return <If when={w.dialog()}>{value => <>
    <View class="absolute inset-0 bg-black/10" onPress={() => w.dialog.set(null)}/>
    <View class="absolute self-center p-4 rounded-xl shadow-lg"
      style={{top:52,width:420,height:value()==="picker"?320:undefined,backgroundColor:colors().canvas,borderColor:colors().line,borderWidth:1}}>
      <If when={value()==="picker"}><BranchPicker w={w}/></If>
      <If when={typeof value()==="object"}><Confirm w={w} request={value() as Request}/></If>
    </View>
  </>}</If>;
}
