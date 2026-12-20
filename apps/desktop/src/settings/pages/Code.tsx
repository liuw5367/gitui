import { Scroll, signal, View } from "nsh";
import { Editor } from "nsh/base";
import { colors } from "../../design/theme";
import { Button, Label, Segments } from "../../ui/Controls";
import { sizes, spacings, type Preferences } from "../../ui/diff/preferences";
import { chinese as zh, t } from "../i18n";
import { FontPicker } from "./FontPicker";

type Props={value:Preferences;change:(v:Partial<Preferences>)=>void};
const example='// GitUI · 代码预览\nexport function branch(name: string) {\n  return name || "main";\n}';
function Toggle(p:{label:string;value:boolean;change:(v:boolean)=>void}) {
  return <View class="flex-row items-center">
    <Label grow text={t(p.label)}/>
    <View style={{width:120}}><Segments label={p.label} options={["Off","On"]} value={p.value?"On":"Off"} change={v=>p.change(v==="On")}/></View>
  </View>;
}

export function EditorPage(p:Props) {
  const choosing=signal(false);
  return <If when={choosing()} else={<Scroll class="flex-1"><View class="gap-3">
    <View class="rounded-lg p-3 gap-2" style={{backgroundColor:colors().canvas}}>
      <View class="flex-row items-center gap-3">
        <Label text={t("Font family")}/><Label grow text={p.value.family} tone="muted"/>
        <Button label="Choose font" action={()=>choosing.set(true)}/>
      </View>
      <Label text={t("Font size")+" · "+p.value.size+" pt"}/>
      <Segments label="Code size" options={sizes.map(String)} value={String(p.value.size)} change={v=>p.change({size:Number(v)})}/>
      <View class="flex-row items-center">
        <Label grow text={t("Line spacing")+" · +"+p.value.spacing+" pt"}/>
        <View style={{width:232}}><Segments label="Code spacing" options={spacings.map(String)} value={String(p.value.spacing)} change={v=>p.change({spacing:Number(v)})}/></View>
      </View>
    </View>
    <View class="rounded-lg overflow-hidden" style={{height:Math.max(115,(p.value.size+p.value.spacing)*4+20),backgroundColor:colors().canvas}}>
      <Editor class="flex-1" readOnly value={example} language="sample.ts" fontFamily={p.value.family}
        fontSize={p.value.size} lineHeight={p.value.size+p.value.spacing} lineNumbers={p.value.numbers}
        highlighting={p.value.syntax} softWrap={p.value.wrap}/>
    </View>
    <View class="rounded-lg p-3 gap-2" style={{backgroundColor:colors().canvas}}>
      <Toggle label="Line numbers" value={p.value.numbers} change={numbers=>p.change({numbers})}/>
      <Toggle label="Syntax highlighting" value={p.value.syntax} change={syntax=>p.change({syntax})}/>
      <Toggle label="Soft wrap" value={p.value.wrap} change={wrap=>p.change({wrap})}/>
    </View>
    <Label size="meta" tone="muted" text={zh()?"差异查看器也会使用这些显示设置。":"These settings also apply to the diff viewer."}/>
  </View></Scroll>}>
    <FontPicker code value={p.value.family} choose={family=>{p.change({family});choosing.set(false);}} close={()=>choosing.set(false)}/>
  </If>;
}
