import { effect, Scroll, Text, View } from "nsh";
import { Icon } from "../ui/Icon";
import { colors, layout, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import type { Workbench } from "./workbench";

function running(w: Workbench) {
  return w.writing() ? [w.writing(), ...w.busy()] : w.busy();
}

export function StatusBar(p: { w: Workbench; open: () => void }) {
  const w = p.w;
  const error = () => w.errors().Write || Object.values(w.errors()).find(Boolean);
  const message = () => w.writing() ? w.writing()+"…" : error() || w.notice() ||
    (w.busy().length ? w.busy().join(" · ")+"…" : "Ready");
  const failed = () => !w.writing() && !!error();
  const tone = () => failed() ? "negative" : w.writing() ? "accent" :
    w.notice() ? "positive" : "muted";
  effect(() => {
    if (!w.notice()) return;
    const timer = setTimeout(() => w.notice.set(""), 4000);
    return () => clearTimeout(timer);
  });
  return <View class="flex-row items-center px-2 gap-2" style={{height:layout.status,
    backgroundColor:failed()?colors().removal:colors().toolbar,borderTopWidth:1,borderColor:colors().line}}>
    <View role="button" accessibilityLabel="Operation details" onPress={p.open}
      class="flex-1 flex-row items-center gap-2 px-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10">
      <Icon name={failed()?"CircleAlert":w.writing()?"RefreshCw":w.notice()?"CircleCheck":
        w.busy().length?"RefreshCw":"GitBranch"} size={14} color={colors()[tone()]} />
      <Label grow bold={failed() || !!w.writing()} size="meta" tone={tone()} text={message()} />
      <If when={running(w).length}><Label text={running(w).length+" active"} tone="accent" size="small" /></If>
      <If when={failed()}><Label text="Details" tone="negative" size="meta" bold /></If>
    </View>
    <If when={w.pushing()}>
      <Button label="Cancel push" action={() => w.pushing()?.cancel()} />
    </If>
  </View>;
}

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
      <Label text={w.repo.version+" · "+running(w).length+" active"} tone="muted" size="meta"/>
      <Scroll class="flex-1">
        <Each of={running(w)}>{name =>
          <View class="flex-row items-center gap-2 py-1">
            <Icon name="RefreshCw" size={14} color={colors().accent} />
            <Label text={name()+"…"} tone="accent" size="meta" grow />
          </View>
        }</Each>
        <Each of={Object.entries(w.errors()).filter(([,value]) => value)}>{entry =>
          <View class="py-2 gap-1">
            <View class="flex-row items-center">
              <Label text={entry()[0]} tone="negative" grow bold />
              <CopyButton text={entry()[1]} label="Copy error"/>
            </View>
            <Selectable><Text style={{color:colors().ink,fontSize:type.meta}}>{entry()[1]}</Text></Selectable>
          </View>
        }</Each>
        <View class="pt-3 pb-1" style={{borderTopWidth:1,borderColor:colors().line}}>
          <Label text="Recent commands" bold size="meta"/>
        </View>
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
