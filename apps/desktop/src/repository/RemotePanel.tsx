import { cleanup, effect, signal, View } from "nsh";
import { Input, MenuButton } from "nsh/base";
import { colors } from "../design/theme";
import { changeRemote, displayRemoteUrl, remoteDetails, type Remote } from "../git/remotes";
import { Button, fieldStyle, Hint, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { t } from "../settings/i18n";
import type { Workbench } from "./workbench";

export function RemotePanel(p:{w:Workbench;query:string}) {
  const rows=signal<Remote[]>([]), open=signal(true);
  effect(()=>{
    void p.w.remotes();
    void p.w.read("Remote URLs",remoteDetails,data=>rows.set(data));
  });
  cleanup(()=>p.w.cancel("Remote URLs"));
  const matches=()=>rows().filter(row=>[row.name,...row.fetch,...row.push].some(value=>displayRemoteUrl(value).toLowerCase().includes(p.query.trim().toLowerCase())));
  return <>
    <View role="button" class="flex-row items-center gap-1 py-2" onPress={()=>open.set(!open())}>
      <Icon name={open()?"ChevronDown":"ChevronRight"} color={colors().muted} size={13}/>
      <Label text={t("Remote repositories")+" · "+matches().length} tone="muted" size="meta" bold/>
    </View>
    <If when={open() || p.query}>
      <If when={p.w.errors()["Remote URLs"]}><Label text={t("Could not read remote addresses")} tone="negative" size="meta"/></If>
      <Each of={matches()}>{row=><View class="flex-row items-center gap-2 px-1 py-1">
        <Icon name="Cloud" size={14} color={colors().accent}/>
        <View class="flex-1">
          <Label text={row().name} bold/>
          <Each of={row().fetch}>{url=><Label text={t("Fetch URL")+" · "+displayRemoteUrl(url())} size="small" tone="muted"/>}</Each>
          <Each of={row().push}>{url=><Label text={t("Push URL")+" · "+displayRemoteUrl(url())} size="small" tone="muted"/>}</Each>
        </View>
        <MenuButton accessibilityLabel={"Remote actions "+row().name} tooltip={<Hint label="Remote actions"/>} disabled={!!p.w.writing()}
          items={[{id:"edit",label:t("Edit remote URLs…")},{id:"remove",label:t("Remove remote…")}] }
          onSelect={e=>p.w.remoteDialog.set({remote:row(),remove:e.id==="remove"})}>
          <Icon name="Ellipsis" color={colors().muted}/>
        </MenuButton>
      </View>}</Each>
    </If>
  </>;
}

export function RemoteDialog(p:{w:Workbench;request:NonNullable<ReturnType<Workbench["remoteDialog"]>>}) {
  const {remote,remove}=p.request;
  const fetch=signal(remote.fetch[0] ?? ""), push=signal(remote.push[0] ?? "");
  const close=()=>p.w.remoteDialog.set(null);
  const disabled=()=>!!p.w.writing() || p.w.busy().includes("Changes") || !remove && (!fetch().trim() || !push().trim());
  function submit() {
    if (disabled()) return;
    close();
    void p.w.write(remove?"Remove remote":"Edit remote",async git=>{
      try { await changeRemote(git,remote,remove,fetch().trim(),push().trim()); }
      catch { throw Error(t("Remote update did not complete. Refresh and check the saved URLs.")); }
    },true);
  }
  return <>
    <View class="absolute inset-0 bg-black/10" onPress={close}/>
    <View class="absolute self-center gap-3 p-4 rounded-xl shadow-lg" style={{top:52,width:460,backgroundColor:colors().canvas,borderWidth:1,borderColor:colors().line}}>
      <Label text={t(remove?"Remove remote…":"Edit remote URLs…")+" · "+remote.name} bold size="title"/>
      <If when={!remove} else={<Label text={t("Remove local remote configuration and tracking branches?")} tone="negative"/>}>
        <Label text={t("Fetch URL")} size="meta"/>
        <Input autoFocus accessibilityLabel="Fetch URL" style={fieldStyle()} value={fetch()} onChange={e=>fetch.set(e.value)}/>
        <Label text={t("Push URL")} size="meta"/>
        <Input accessibilityLabel="Push URL" style={fieldStyle()} value={push()} onChange={e=>push.set(e.value)}/>
        <If when={remote.fetch.length>1 || remote.push.length>1}><Label text={t("Other URLs stay unchanged.")} size="meta" tone="muted"/></If>
      </If>
      <View class="flex-row justify-end gap-2">
        <Button label="Cancel" action={close}/><Button primary label={remove?"Remove remote":"Save"} disabled={disabled()} action={submit}/>
      </View>
    </View>
  </>;
}
