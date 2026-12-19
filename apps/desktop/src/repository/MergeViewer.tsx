import { signal, View } from "nsh";
import { Editor } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { applyBlocks, type Conflict } from "../git/conflicts";
import { assemble, type MergeSource, type PickSide } from "../git/mergeBlocks";
import type { Workbench } from "./workbench";

export function MergeViewer(p:{w:Workbench; conflict:Conflict; source:MergeSource; close:()=>void}) {
  const {w,conflict,source}=p;
  const index=signal(0);
  const picks=signal<(PickSide|undefined)[]>([]);
  const confirm=signal(false);
  const complete=signal(false);
  const block=()=>source.blocks[index()];
  const remaining=()=>source.blocks.length-picks().filter(Boolean).length;
  const busy=()=>!!w.writing() || w.busy().includes("Changes");
  const rebase=conflict.operation?.kind==="Rebase";
  function choose(value?:PickSide) {
    const next=picks().slice();
    next[index()]=value;
    picks.set(next);
  }
  function result() {
    if (complete()) return assemble(source,picks());
    const selected=picks()[index()];
    return selected==="Left"?block().left:selected==="Right"?block().right:
      selected==="Both"?block().left+block().right:source.text.slice(block().start,block().end);
  }
  function apply() {
    if (remaining() || busy() || w.preview().conflict!==conflict) return;
    const selected=picks();
    confirm.set(false);
    void w.write("Apply result",git=>applyBlocks(git,conflict,selected));
  }
  function pane(title:string,get:()=>string) {
    return <View class="flex-1 gap-1" style={{backgroundColor:colors().sidebar}}>
      <View class="px-2 py-1"><Label text={title} bold size="meta"/></View>
      <If when={get()} else={<Label text="Empty" tone="muted"/>}>
        <Editor class="flex-1" readOnly value={get()} language={conflict.file.path} softWrap={false}
          lineNumbers fontFamily="Menlo" fontSize={12} lineHeight={18}/>
      </If>
    </View>;
  }
  return <View class="flex-1 gap-1">
    <View class="flex-row items-center px-2 gap-1">
      <Button compact label="Previous conflict" icon="ArrowUp" disabled={complete() || index()===0} action={()=>index.set(index()-1)}/>
      <Label text={(index()+1)+" / "+source.blocks.length+" · L"+block().line} mono size="meta"/>
      <Button compact label="Next conflict" icon="ArrowDown" disabled={complete() || index()===source.blocks.length-1} action={()=>index.set(index()+1)}/>
      <Label grow text={remaining()+" unresolved"} tone={remaining()?"modified":"accent"}/>
      <Button label={complete()?"Blocks":"Full result"} disabled={confirm()} action={()=>complete.set(!complete())}/>
      <Button label="Whole file" disabled={confirm()} action={p.close}/>
    </View>
    <If when={complete()} else={<View class="flex-row flex-1 gap-1">
      {pane(rebase?"Rebase base":"Yours",()=>block().left)}
      {pane("Result",result)}
      {pane(rebase?"Replayed commit":"Theirs",()=>block().right)}
    </View>}>{pane("Full result",result)}</If>
    <View class="flex-row items-center gap-1 p-1" style={{backgroundColor:colors().toolbar}}>
      <If when={confirm()} else={<>
        <If when={!complete()}>
          <Each of={["Left","Both","Right"] as PickSide[]}>{item=>
            <Button label={"Take "+item()} primary={picks()[index()]===item()} action={()=>choose(item())}/>
          }</Each>
          <Button compact label="Reset block" icon="RotateCcwClock" disabled={!picks()[index()]} action={()=>choose()}/>
        </If>
        <View class="flex-1"/>
        <Button label="Apply result" disabled={busy() || !!remaining()} action={()=>{complete.set(true);confirm.set(true);}}/>
      </>}>
        <Label grow text={"Replace and stage "+conflict.file.path+"?"} tone="negative"/>
        <Button label="Cancel" action={()=>confirm.set(false)}/>
        <Button primary label="Confirm result" disabled={busy()} action={apply}/>
      </If>
    </View>
  </View>;
}
