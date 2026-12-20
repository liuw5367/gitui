import { uiFamily } from "../design/appearance";
import { chinese } from "../settings/i18n";
import { formatDate } from "../settings/format";
import { Sha } from "../ui/Sha";
import { signal, Scroll, Text, View } from "nsh";
import { colors, type } from "../design/theme";
import { shortSha } from "../git/parse";
import { Selectable } from "../ui/Copy";
import { Button, Label, Segments } from "../ui/Controls";
import { ChangeStats } from "../ui/files/ChangeStats";
import type { Workbench } from "./workbench";

export function Details(p: { w: Workbench }) {
  const expanded = signal("");
  const w = p.w;
  const sum = (key:"added"|"deleted") => w.detail().files.reduce((n,f) => n + (f[key] ?? 0), 0);
  return <If when={w.selected()}>{commit =>
    <>
      <If when={w.picked().length>1}>
        <View class="flex-row items-center">
          <Label grow bold text={w.comparing() ? shortSha(w.picked()[1].sha)+" → "+shortSha(w.picked()[0].sha) : w.picked().length+(chinese()?" 个提交":" commits")} />
          <If when={w.picked().length===2}><Button label={w.comparing()?"Separate":"Compare"} action={() => {
            w.comparing.set(!w.comparing()); w.showTab("Commit");
          }} /></If>
        </View>
      </If>
      <If when={w.picked().length<2}>
      <Scroll style={{maxHeight:"34%",flexShrink:1}}>
        <Selectable>
          <Text style={{fontFamily:uiFamily(),fontSize:type.body,fontWeight:600,color:colors().ink}}>{commit().title}</Text>
          <If when={w.detail().body}><Text style={{fontFamily:uiFamily(),fontSize:type.meta,color:colors().ink}}>{w.detail().body}</Text></If>
          <Text style={{fontFamily:uiFamily(),fontSize:type.meta,color:colors().muted}}>{commit().author+" <"+commit().email+">"}</Text>
          <Label text={formatDate(commit().authored,true)} tone="muted" size="small" />
          <If when={commit().author !== commit().committer || commit().authored !== commit().time}>
            <Label text={commit().committer+" · "+formatDate(commit().time,true)} size="small" />
          </If>
        </Selectable>
        <Each of={commit().parents}>{(id,index)=>
          <Button label={(chinese()?"父提交 ":"Parent ")+(index()+1)+" · "+shortSha(id())}
            action={()=>w.openParent(id())}/>
        }</Each>
        <If when={commit().parents.length>1 && !w.tree()}>
          <Label text={chinese()?"与首个父提交比较":"First parent diff"} size="small"/>
        </If>
      </Scroll>
      <View class="flex-row items-center gap-1">
        <Label text={w.refs().filter(r => r.sha === commit().sha).map(r => r.name).join(", ")} size="meta" tone="accent" />
        <Sha value={commit().sha} toggle={() => expanded.set(expanded()===commit().sha ? "" : commit().sha)} />
        <View class="flex-1" />
        <If when={!w.tree()}>
        <ChangeStats summary added={sum("added")} deleted={sum("deleted")} />
        </If>
      </View>
      <If when={expanded()===commit().sha}>
        <Selectable><Text style={{fontSize:type.small,fontFamily:"Menlo",color:colors().ink}}>{commit().sha}</Text></Selectable>
      </If>
      <Segments label="Commit files" options={["Show changes","Repository tree"]}
        value={w.tree()?"Repository tree":"Show changes"} change={mode=>{
          if(w.tree()===(mode==="Repository tree")) return;
          w.tree.set(mode==="Repository tree");
          w.showTab("Commit");
        }}/>
      </If>
    </>
  }</If>;
}
