import { cleanup, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors, type } from "../design/theme";
import { shortSha } from "../git/parse";
import { prepare, applyPlan, type Plan, type Rewrite } from "../git/rewrite";
import { Label, Button } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function RewriteDialog(p:{w:Workbench;request:Rewrite}) {
  const w=p.w, req=p.request;
  const plan=signal<Plan|null>(null);
  const message=signal("");
  void w.read("Plan",git=>prepare(git,req),data=>{
    message.set(data.message);
    plan.set(data);
  });
  cleanup(()=>w.cancel("Plan"));
  function submit() {
    const draft=plan();
    if (!draft || w.writing() || w.busy().includes("Changes")) return;
    const text=message();
    w.rewrite.set(null);
    void w.write(req.mode,async git=>{
      await applyPlan(git,req,draft.rows,text);
      w.resetNavigation();
    });
  }
  return <>
    <View class="absolute inset-0 bg-black/10" onPress={()=>w.rewrite.set(null)}/>
    <View class="absolute self-center p-4 gap-3 rounded-xl shadow-lg"
      style={{top:48,width:548,maxHeight:"84%",backgroundColor:colors().canvas,borderColor:colors().line,borderWidth:1}}>
      <Label text={req.mode+" · "+req.head} bold size="title"/>
      <If when={plan()} else={<Label text={w.errors().Plan || "Checking history…"} tone="muted"/>}>{data => <>
        <Label text={shortSha(data().rows[0].commit.sha)+" → "+shortSha(req.sha)+" · "+data().rows.length+" commits in range"} mono size="meta"/>
        <If when={req.mode==="Squash"}>
          <Label text={"Combine "+req.selected.length+" commits · "+req.selected.map(c=>shortSha(c.sha)).join(" + ")} size="meta" tone="accent"/>
        </If>
        <Input multiline accessibilityLabel="New commit message" value={message()} onChange={e=>message.set(e.value)}
          style={{height:140,padding:8,fontSize:type.body,color:colors().ink,backgroundColor:colors().sidebar,borderRadius:6}}/>
        <Label text="This rewrites local history. Published commits may require a force push." size="meta" tone="modified"/>
      </>}</If>
      <View class="flex-row justify-end gap-2">
        <Button label="Cancel" action={()=>w.rewrite.set(null)}/>
        <Button label={req.mode} primary disabled={!plan() || !message().trim() || !!w.writing()} action={submit}/>
      </View>
    </View>
  </>;
}
