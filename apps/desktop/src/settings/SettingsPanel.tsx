import { t } from "./i18n";
import { List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { Label, Button, fieldStyle, Segments } from "../ui/Controls";
import { chooseFolder } from "../repository/open";
import { saveSettings, settings, settingsError, type Settings } from "./store";
import { detect, names, versions, system } from "./tools";
import { scan } from "./scan";
import { checkRelease, version, openRelease } from "./release";

export function SettingsPanel(p:{close:()=>void; open:(path:string)=>void}) {
  const page=signal("General");
  const draft=signal(settings());
  const folder=signal(settings().roots[0] ?? "");
  const results=signal<string[]>(settings().repositories);
  const report=signal<string[]>([]);
  const busy=signal(false);
  const note=signal(settingsError());
  const download=signal(false);
  const latest=signal("");
  const zh=()=>draft().language==="中文";
  function patch(data:Partial<Settings>) {draft.set({...draft(),...data});}
  async function task(work:()=>Promise<void>) {
    if (busy()) return;
    busy.set(true); note.set("");
    try { await work(); } catch(e) {note.set(String(e));} finally {busy.set(false);}
  }
  async function verify() {
    const value=await detect(draft().tools);
    const info=await versions(value);
    report.set(names.map((key,i)=>info[i]+"   "+value.paths[key]));
    return value;
  }
  async function save() {
    const data=draft(),value=await detect(data.tools);
    await saveSettings(data,value); p.close();
  }
  async function search() {
    const root=folder().trim();
    const reply=await scan(root);
    results.set(reply.found.sort());
    patch({repositories:reply.found,roots:[root,...draft().roots.filter(r=>r!==root)].slice(0,10)});
    note.set(reply.found.length+(zh()?" 个仓库":" repositories")+" · "+reply.skipped+(zh()?" 个目录无法访问":" inaccessible")+(reply.limited?" · Limit reached":""));
  }
  async function check() {
    latest.set(""); download.set(false);
    const info=await checkRelease();
    latest.set(info.tag); download.set(info.download);
    note.set(info.available?(zh()?"发现新版本 ":"Update available ")+info.tag:(zh()?"已是最新版本":"Up to date"));
  }
  return <View class="absolute inset-0 bg-black/10 items-center justify-center">
    <View class="rounded-xl shadow-lg p-4 gap-3" style={{width:650,height:410,backgroundColor:colors().canvas}}>
      <Label bold size="title" text={zh()?"设置":"Settings"}/>
      <Segments label="Settings pages" options={["General","Repositories","Tools","Updates"]} value={page()}
        change={v=>{page.set(v);note.set("");}}/>
      <View class="flex-1 gap-2">
        <If when={page()==="General"}>
          <Label bold text={zh()?"界面语言":"Language"}/>
          <Segments label="Language" options={["English","中文"]} value={draft().language} change={v=>patch({language:v as Settings["language"]})}/>
          <Label bold text={zh()?"日期格式":"Date format"}/>
          <Segments label="Date format" options={["Compact","Absolute","Relative"]} value={draft().date} change={v=>patch({date:v as Settings["date"]})}/>
          <Label size="meta" tone="muted" text={zh()?"绝对日期使用本地时间 YYYY-MM-DD HH:mm:ss":"Absolute dates use local time · YYYY-MM-DD HH:mm:ss"}/>
        </If>
        <If when={page()==="Tools"}>
          <View class="flex-row items-center">
            <Label grow text={zh()?"留空使用系统路径，仅指定可信程序":"Leave blank for system tools · Use trusted executables only"} tone="muted" size="meta"/>
            <Button label="Reset paths" action={()=>{patch({tools:system});report.set([]);}}/>
            <Button label="Detect" disabled={busy()} action={()=>void task(async()=>{await verify();})}/>
          </View>
          <Each of={names}>{(name,i)=><View class="gap-1">
            <View class="flex-row gap-2 items-center">
              <View style={{width:44}}><Label mono text={name()}/></View>
              <Input class="flex-1" accessibilityLabel={name()+" path"} value={draft().tools[name()]} placeholder={"/path/to/"+name()}
                onChange={e=>{report.set([]);patch({tools:{...draft().tools,[name()]:e.value}});}} style={fieldStyle()}/>
            </View>
            <Label size="meta" tone="muted" text={report()[i()] ?? " "}/>
          </View>}</Each>
        </If>
        <If when={page()==="Repositories"}>
          <View class="flex-row gap-2 items-center">
            <Input class="flex-1" accessibilityLabel="Scan folder" placeholder={t("/Users/…/Projects")} value={folder()} onChange={e=>folder.set(e.value)} style={fieldStyle()}/>
            <Button label="Browse…" disabled={busy()} action={()=>void task(async()=>{const path=await chooseFolder();if(path) folder.set(path);})}/>
            <Button label="Scan" primary disabled={busy() || !folder()} action={()=>void task(search)}/>
          </View>
          <If when={results().length}><Button label="Clear scan" action={()=>{results.set([]);patch({repositories:[]});}}/></If>
          <If when={!results().length}><Each of={draft().roots.slice(0,4)}>{path=>
            <Button label={path()} action={()=>folder.set(path())}/>
          }</Each></If>
          <List class="flex-1" each={results()} estimatedItemSize={32} keyExtractor={row=>row}>
            {path=><View class="flex-row items-center h-8 gap-2">
              <Label grow text={path()} size="meta"/>
              <Button label="Open" disabled={busy()} action={()=>void task(async()=>{await save();p.open(path());})}/>
            </View>}
          </List>
        </If>
        <If when={page()==="Updates"}>
          <Label text={"GitUI  "+version} bold size="heading"/>
          <Label text={t("liuw5367/gitui · GitHub Releases")} tone="muted"/>
          <View class="flex-row gap-2">
            <Button label="Check for updates" primary disabled={busy()} action={()=>void task(check)}/>
            <If when={download()}><Button label={zh()?"下载更新":"Download update"} disabled={busy()} action={()=>void task(()=>openRelease(latest(),true))}/></If>
            <Button label={latest()?"Open "+latest():"GitHub Releases"} disabled={busy()} action={()=>void task(()=>openRelease(latest()))}/>
          </View>
        </If>
      </View>
      <Label text={busy()?"…":note()} tone="modified" size="meta"/>
      <View class="flex-row justify-end gap-2">
        <Button label="Cancel" disabled={busy()} action={p.close}/>
        <Button label="Save settings" primary disabled={busy()} action={()=>void task(save)}/>
      </View>
    </View>
  </View>;
}
