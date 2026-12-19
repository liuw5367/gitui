import { Scroll, Text, View } from "nsh";
import { colors, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import type { Workbench } from "./workbench";

export function Activity(p: { w: Workbench; close: () => void }) {
  const w = p.w;
  return <>
    <View class="absolute inset-0 bg-black/10" onPress={p.close} />
    <View class="absolute top-11 right-3 gap-2 p-3 rounded-xl shadow-lg"
      style={{width:400, height:"72%",backgroundColor:colors().canvas,borderColor:colors().line,borderWidth:1}}>
      <View class="flex-row items-center">
        <Label text="Git operations" bold size="title" grow />
        <Button compact label="Close activity" icon="X" action={p.close}/>
      </View>
      <Label text={w.repo.version+" · "+w.busy().length+" active"} tone="muted" size="meta"/>
      <Scroll class="flex-1">
        <Each of={Object.entries(w.errors()).filter(([,value]) => value)}>{entry =>
          <View class="py-2 gap-1">
            <View class="flex-row items-center">
              <Label text={entry()[0]} tone="negative" grow bold />
              <CopyButton text={entry()[1]} label="Copy error"/>
            </View>
            <Selectable><Text style={{color:colors().ink,fontSize:type.meta}}>{entry()[1]}</Text></Selectable>
          </View>
        }</Each>
        <Each of={w.entries()}>{entry =>
          <View class="flex-row items-center py-1 gap-3">
            <Label text={"git "+entry().operation} size="meta" mono grow />
            <Label text={entry().ms+" ms"} tone="muted" size="meta" />
            <Label text={entry().code === null ? "Stopped" : "Exit "+entry().code} size="meta" tone="muted" />
          </View>
        }</Each>
      </Scroll>
    </View>
  </>;
}
