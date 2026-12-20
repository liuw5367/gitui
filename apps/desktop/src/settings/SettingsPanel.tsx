import { PerformancePage } from "./pages/Performance";
import { historyDefaults } from "./performance";
import { GitPage } from "./pages/Git";
import { gitDefaults } from "./git";
import { Shortcuts } from "./pages/Shortcuts";
import { defaultKeys } from "./actions";
import { EditorPage, DiffPage } from "./pages/Code";
import { codeStyle, saveCodeStyle } from "./code";
import { defaults as codeDefaults, type Preferences } from "../ui/diff/preferences";
import { appearance, standard } from "../design/appearance";
import { AppearancePage } from "./pages/Appearance";
import { Theme } from "./pages/Theme";
import { chinese, t } from "./i18n";
import { List, signal, cleanup, setColorScheme, View, Scroll, windowSize } from "nsh";
import { Input } from "nsh/base";
import { Navigation } from "./Navigation";
import { Icon } from "../ui/Icon";
import { formatDate } from "./format";
import { colors } from "../design/theme";
import { Label, Button, fieldStyle, Segments } from "../ui/Controls";
import { chooseFolder } from "../repository/open";
import { saveSettings, settings, settingsError, type Settings } from "./store";
import { detect, names, versions, system } from "./tools";
import { scan } from "./scan";
import { frequencies, type Frequency } from "./schedule";
import { checkRelease, version } from "./release";

export function SettingsPanel(p:{close:()=>void; open:(path:string)=>void}) {
  const page=signal("General");
  const draft=signal(settings());
  const code=signal(codeStyle());
  const changeCode=(v:Partial<Preferences>)=>code.set({...code(),...v});
  cleanup(()=>{setColorScheme(settings().scheme);appearance.set(settings().appearance);});
  const folder=signal(settings().roots[0] ?? "");
  const results=signal<string[]>(settings().repositories);
  const report=signal<string[]>([]);
  const busy=signal(false);
  const note=signal(settingsError());
  const warning=signal(!!settingsError());
  const zh=chinese;
  const sample=Math.floor(Date.now()/1000)-7200;
  const box=()=>({borderRadius:10,borderWidth:1,borderColor:colors().line,backgroundColor:colors().canvas});
  function patch(data:Partial<Settings>) {draft.set({...draft(),...data});}
  async function task(work:()=>Promise<void>) {
    if (busy()) return;
    busy.set(true); note.set(""); warning.set(false);
    try { await work(); } catch(e) {warning.set(true);note.set(String(e));} finally {busy.set(false);}
  }
  async function verify() {
    const value=await detect(draft().tools);
    const info=await versions(value);
    report.set(names.map((key,i)=>draft().tools[key] || !value.paths[key] ? info[i] : info[i]+" · "+value.paths[key]));
    return value;
  }
  async function save() {
    const data=draft(),value=await detect(data.tools);
    if (code()!==codeStyle()) await saveCodeStyle(code());
    await saveSettings(data,value); p.close();
  }
  async function search() {
    const root=folder().trim();
    const reply=await scan(root);
    results.set(reply.found.sort());
    patch({repositories:reply.found,roots:[root,...draft().roots.filter(r=>r!==root)].slice(0,10)});
    warning.set(!!reply.skipped || reply.limited);
    const messages=[zh()?"扫描完成":"Scan complete"];
    if (reply.skipped) messages.push(reply.skipped+(zh()?" 个目录无法访问":" inaccessible"));
    if (reply.limited) messages.push(zh()?"已达扫描上限":"Limit reached");
    note.set(messages.join(" · "));
  }
  return <View class="absolute inset-0 bg-black/10 items-center justify-center">
    <View class="flex-row rounded-xl overflow-hidden shadow-lg" style={{width:Math.min(780,windowSize().width-40),height:Math.min(540,windowSize().height-48),backgroundColor:colors().toolbar}}>
      <Navigation page={page()} change={v=>{page.set(v);note.set("");}}/>
      <View class="flex-1">
        <View class="flex-1 px-5 pt-5 pb-3 gap-3">
          <Label bold size="title" text={t(page())}/>
          <If when={page()==="General"}>
            <Scroll class="flex-1"><View class="gap-3">
            <Theme value={draft().scheme} change={scheme=>{patch({scheme});setColorScheme(scheme);}}/>
            <View class="px-4" style={box()}>
              <View class="flex-row items-center py-3">
                <Label grow text={zh()?"界面语言":"Language"}/>
                <View style={{width:218}}><Segments label="Language" options={["English","中文"]} value={draft().language} change={v=>patch({language:v as Settings["language"]})}/></View>
              </View>
              <View class="flex-row items-center py-3" style={{borderTopWidth:1,borderColor:colors().line}}>
                <Label grow text={zh()?"日期格式":"Date format"}/>
                <View style={{width:300}}><Segments label="Date format" options={["Compact","Absolute","Relative"]} value={draft().date} change={v=>patch({date:v as Settings["date"]})}/></View>
              </View>
            </View>
            <View class="flex-row items-center px-1">
              <Label grow size="meta" tone="muted" text={zh()?"日期预览 · 本地时间":"Date preview · Local time"}/>
              <Label size="meta" mono text={formatDate(sample,false,draft().date)}/>
            </View>
            </View></Scroll>
          </If>
          <If when={page()==="Appearance"}>
            <AppearancePage value={draft().appearance} change={v=>{appearance.set(v);patch({appearance:v});}}/>
          </If>
          <If when={page()==="Editor"}><EditorPage value={code()} change={changeCode}/></If>
          <If when={page()==="Diff viewer"}><DiffPage value={code()} change={changeCode}/></If>
          <If when={page()==="Shortcuts"}><Shortcuts value={draft().keys} change={keys=>patch({keys})}/></If>
          <If when={page()==="Git defaults"}><GitPage value={draft().git} change={git=>patch({git})}/></If>
          <If when={page()==="Performance"}><PerformancePage value={draft().performance} change={performance=>patch({performance})}/></If>
          <If when={page()==="Tools"}>
            <Scroll class="flex-1"><View class="gap-3">
            <Label text={zh()?"路径留空时使用系统工具。请只指定可信程序。":"Leave paths blank for system tools. Choose trusted executables only."} tone="muted" size="meta"/>
            <View class="p-3 gap-2" style={box()}>
              <Each of={names}>{(name,i)=><View class="gap-1">
                <View class="flex-row gap-2 items-center">
                  <View style={{width:48}}><Label text={name()==="git"?"Git":name()==="node"?"Node":"npx"}/></View>
                  <Input class="flex-1" accessibilityLabel={name()+" path"} value={draft().tools[name()]} placeholder={"/path/to/"+name()}
                    onChange={e=>{report.set([]);patch({tools:{...draft().tools,[name()]:e.value}});}} style={fieldStyle()}/>
                </View>
                <View style={{paddingLeft:56}}><Label size="meta" tone="muted" text={report()[i()] ?? " "}/></View>
              </View>}</Each>
            </View>
            <View class="flex-row justify-end gap-2">
              <Button label="Reset paths" action={()=>{patch({tools:system});report.set([]);}}/>
              <Button icon="RefreshCw" label="Detect" disabled={busy()} action={()=>void task(async()=>{await verify();})}/>
            </View>
            </View></Scroll>
          </If>
          <If when={page()==="Repositories"}>
            <View class="gap-2 p-3" style={box()}>
              <Label text={zh()?"扫描目录":"Scan folder"} bold/>
              <View class="flex-row gap-2 items-center">
                <Input class="flex-1" accessibilityLabel="Scan folder" placeholder={t("/Users/…/Projects")} value={folder()} onChange={e=>folder.set(e.value)} style={fieldStyle()}/>
                <Button label="Browse…" disabled={busy()} action={()=>void task(async()=>{const path=await chooseFolder();if(path) folder.set(path);})}/>
                <Button label="Scan" primary disabled={busy() || !folder()} action={()=>void task(search)}/>
              </View>
            </View>
            <If when={results().length}>
              <View class="flex-row items-center">
                <Label grow bold text={t("Repositories")+" · "+results().length}/>
                <Button label="Clear scan" action={()=>{results.set([]);patch({repositories:[]});}}/>
              </View>
            </If>
            <If when={!results().length}>
              <Label tone="muted" size="meta" text={draft().roots.length?(zh()?"最近扫描":"Recently scanned"):(zh()?"选择项目目录以查找 Git 仓库。":"Choose a project folder to find Git repositories.")}/>
              <Each of={draft().roots.slice(0,4)}>{path=>
                <Button icon="Folder" label={path()} action={()=>folder.set(path())}/>
              }</Each>
            </If>
            <List class="flex-1" each={results()} estimatedItemSize={34} keyExtractor={row=>row}>
              {path=><View class="flex-row items-center gap-2" style={{height:34,borderTopWidth:1,borderColor:colors().line}}>
                <Icon name="FolderGit2" color={colors().accent}/>
                <Label grow text={path()} size="meta"/>
                <Button label="Open" disabled={busy()} action={()=>void task(async()=>{await save();p.open(path());})}/>
              </View>}
            </List>
          </If>
          <If when={page()==="Updates"}>
            <Scroll class="flex-1"><View class="gap-3">
            <View class="p-4 gap-3" style={box()}>
              <View class="flex-row items-center gap-3">
                <Icon name="GitBranch" size={26} color={colors().accent}/>
                <View class="flex-1 gap-1">
                  <Label text={"GitUI  "+version} bold size="title"/>
                  <Label text="liuw5367/gitui · GitHub Releases" size="meta" tone="muted"/>
                </View>
                <Button label="Check for updates" disabled={busy()} action={()=>void task(()=>checkRelease(zh()))}/>
              </View>
              <View class="pt-3 gap-2" style={{borderTopWidth:1,borderColor:colors().line}}>
                <Label text={zh()?"自动检查更新":"Automatically check for updates"}/>
                <Segments label="Update frequency" options={[...frequencies]} value={draft().updates}
                  change={value=>patch({updates:value as Frequency})}/>
              </View>
            </View>
            <Label size="meta" tone="muted" text={draft().updates==="Weekly"
              ? (zh()?"距上次检查满 7 天后的首次启动时检查。":"Checks on the first launch 7 days after the last check.")
              : draft().updates==="Never" ? (zh()?"仅手动检查更新。":"Only checks when you request it.")
              : (zh()?"从程序坞重新打开窗口不会重复检查。":"Reopening a window from the Dock won’t check again.")}/>
            </View></Scroll>
          </If>
        </View>
        <View class="flex-row items-center px-4 py-3 gap-2" style={{borderTopWidth:1,borderColor:colors().line}}>
          <If when={["Appearance","General","Editor","Diff viewer","Shortcuts","Git defaults","Performance"].includes(page())}>
            <Button label="Restore defaults" disabled={busy()} action={()=>{
              if (page()==="Appearance") {appearance.set(standard);patch({appearance:standard});}
              else if (page()==="Editor") {
                const {family,size,spacing,wrap,numbers,syntax}=codeDefaults;
                changeCode({family,size,spacing,wrap,numbers,syntax});
              }
              else if (page()==="Diff viewer") {
                const {mode,inline,context,ignore}=codeDefaults;
                changeCode({mode,inline,context,ignore});
              }
              else if (page()==="Shortcuts") patch({keys:defaultKeys});
              else if (page()==="Git defaults") patch({git:gitDefaults});
              else if (page()==="Performance") patch({performance:historyDefaults});
              else {setColorScheme("system");patch({scheme:"system",date:"Compact",language:"English"});}
            }}/>
          </If>
          <Label grow text={busy()?"…":note()} tone={warning()?"modified":"muted"} size="meta"/>
          <Button label="Cancel" disabled={busy()} action={p.close}/>
          <Button label="Save settings" primary disabled={busy()} action={()=>void task(save)}/>
        </View>
      </View>
    </View>
  </View>;
}
